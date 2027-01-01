#!/usr/bin/env python3
"""supersteward.py: Supersteward's command line. SKILL.md, one folder up, explains the loop.

  supersteward.py doctor                        what this computer has, and what to install
  supersteward.py init DIR                      start a Supersteward folder: config, round, costs, work
  supersteward.py example DIR                   a complete example, with mock-up films and stills made here
  supersteward.py media IN... [--out DIR]       make films and stills page-ready (H.264 MP4 with a poster, or JPEG/PNG)
  supersteward.py compare A B --out FILE        two films side by side at the same height (before | after)
  supersteward.py build DIR                     check the round and its media, write DIR/out/index.html and out/publish.json
  supersteward.py published DIR [--slug S --url U]   after a publish succeeded: remember what the artifact now holds
  supersteward.py stale DIR LISTING             files on the artifact the page no longer uses (LISTING: list_files output)
  supersteward.py answered DIR --db FILE [--summary FILE] [--note TEXT]     the sends in the db: what Claude acts on
  supersteward.py answered DIR --db FILE --thread ID|--send ID --status replied|resolved   settle that one send
  supersteward.py answered DIR --db FILE --use-drafts   only when the reviewer says in chat to use their saved answers
  supersteward.py lessons DIR --round R --why TEXT --dead-end TEXT --next TEXT [--text TEXT | --file F] [--show]
                                                Claude's lessons for a round, kept apart from the reviewer's words
  supersteward.py cost DIR start|agent|transcript|published|answered|usage|break|note|show ...
  supersteward.py work DIR add|update|refresh|show ...   who is working on what, where, and its git state
  supersteward.py sync DIR                      the live Progress record for the page's db (out/progress.json)

Exit codes, the same as check_page.mjs: 0 it's done; 1 it ran and the answer is no (the round, the work or the page has a
problem, nothing was sent, something is missing in doctor); 2 it couldn't run (a file is missing or unreadable, a command
used wrongly, a tool missing, a crash).

Needs Python 3.9+, ffmpeg and ffprobe for media, and git for work. Nothing else.
"""
import argparse
import bisect
import datetime as dt
import difflib
from decimal import Decimal, InvalidOperation, ROUND_DOWN, ROUND_HALF_UP
import errno
import glob
import hashlib
import html
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import traceback
import unicodedata
from urllib.parse import quote, unquote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
SELF = os.path.join(HERE, os.path.basename(__file__))   # what build runs a second time, from scratch
SKILL = os.path.dirname(HERE)
TEMPLATE = os.path.join(SKILL, 'template')
STARTER = os.path.join(SKILL, 'starter')
EXAMPLE = os.path.join(SKILL, 'example')

VIDEO_EXT = {'.mp4'}
IMAGE_EXT = {'.jpg', '.jpeg', '.png', '.webp', '.gif'}
CONVERT_EXT = {'.mov', '.m4v', '.webm', '.mkv', '.avi', '.heic', '.heif', '.avif', '.tif', '.tiff', '.bmp'}
FILE_MAX = 32 * 1024 * 1024        # publish_files takes at most 32 MiB a file
CALL_MAX_BYTES = 60_000_000        # and 64 MiB in one call: keep a margin
CALL_MAX_FILES = 250               # and 256 files in one call
ARTIFACT_MAX_FILES = 512           # an artifact holds at most 512 files
FRESH_TIMEOUT = 600                # build's second build, from scratch, in seconds
DB_DOC_MAX = 256 * 1024            # and its db at most 256 KiB in one document
ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
SAFE_PATH = re.compile(r'^[A-Za-z0-9._/-]+$')   # media paths go into URLs as they are
WORK_STATUS = ('working', 'waiting', 'review', 'stuck', 'done', 'dropped', 'queued')
# queued (the page says Up next): agreed to and not started. It is kept apart and counted nowhere.
OVER = ('done', 'dropped')
# What a piece of work is doing now, in one of a few stable words, only while it is in progress or being checked.
WORK_PHASES = ('reading', 'planning', 'editing', 'building', 'checking', 'reviewing')
NOW_STATUS = ('working', 'review')
STEP_MAX, PROGRESS_OF_MAX = 200, 40   # characters in the step it is on, and in what its progress counts
STEPS_MAX = 6                         # ended steps a piece keeps, the newest
OUT_MAX, OUT_LINES = 800, 12          # characters and lines kept of what an ended step gave back
WORK_MAX, ROUNDS_MAX = 60, 30     # what the live record holds at most (totals says how much there is)
MONEY_NEAR = Decimal('0.8')       # Near budget from 80% of it, Over budget past it (as on the page)
SOURCES = ('hand', 'notification', 'transcript', 'host')     # where a token figure was read
WHO_KINDS = ('main', 'session', 'subagent', 'person')
EFFORTS = ('low', 'medium', 'high', 'xhigh', 'max', 'ultra')
MODES = ('one', 'many', 'none')
# A verdict card (round.json's mode "verdict") asks for one of these, one tap each: finished work, approved or sent back
# with a note. It is built as a one-pick card with these choices, so no record, fingerprint or snapshot holds "verdict".
VERDICT_CHOICES = ({'id': 'approve', 'label': 'Approve'}, {'id': 'changes', 'label': 'Needs changes'})
KINDS = ('motion', 'look', 'text')
REVERSIBLE = ('easy', 'hard')
TEXT_MAX = 2000                    # characters in one text option: a wording to compare, not a document
FILE_NAME_MAX = 120                # characters in the file a code option names
ALT_MAX = 200                      # characters in what a picture or film shows, for someone who can't see it
EVIDENCE_MAX = 80                  # characters in a card's evidence line, or in its "how"
WHERE_MAX = 40                     # characters in its "where"
UNSURE_MOST, UNSURE_MAX = 3, 120   # how many doubts a card marks, and the characters in one's words and in its why
# What never comes from the page (references/answers.md): an action that does it runs only on the reviewer's own words
# in chat, whatever the page recorded. The build refuses a card whose action does it (acts_for_owner) and warns when an
# action only names one; the answered digest always says it.
OWNER_ONLY_ACTION = re.compile(r'(?:\b|_)(?:re|auto|force)?(?:merg|push|publish)', re.I)
# An action is one of these unless each such word in it plainly only names something, in one of these few whole phrases:
# "the merged build" (something already merged; "this merged" is an order), "enable push notifications", "fix merge
# conflicts", "without publishing", "update the publishing guide" (following one would publish), "the publisher".
# Anything else counts as doing it: reading a mention as an action costs a rewording, the other way round could set a
# merge going.
OWNER_ONLY_MENTION = re.compile(
    r'\b(?:the|a|an)\s+(?:merged|pushed|published)\s+(?!(?:to|into|in|on|onto|by|with|from|and|or|then|before|after)\b)(?=\w)'
    r'|\b(?:on|off|of|for|about|the|a)\s+push\s+(?:notification|alert)s?\b'
    r'|\b(?:enable|disable|fix|test|check)\s+push\s+(?:notification|alert)s\b(?!-)'
    r'|\b(?:the|a|any|all|fix|resolve)\s+merge\s+conflicts?\b(?!-)'
    r'|\bwithout\s+(?:merging|pushing|publishing)\b'
    r'|\b(?:update|fix|edit|write|draft|review)\s+(?:(?:the|a|an|our)\s+)?(?:merging|pushing|publishing)\s+guides?\b(?!-)'
    r'|\b(?:the|a|an|our)\s+publishers?\b', re.I)
OWNER_ONLY_RUN = 'only the reviewer\'s own words in chat do, whatever the page recorded'
# What a pick (or a piece of work) rests on, in three states, each shown with a glyph and its word, never colour alone:
# verified (seen: run, measured or filmed), inferred (reasoned from code, docs or data, not run) or unverified.
EVIDENCE_STATES = ('verified', 'inferred', 'unverified')
CHECKS_TEXT = {'what': 120, 'where': 120, 'skipped': 120, 'rev': 40, 'why': 140}    # a check run's plain fields, and their length
# A score or a percentage in an evidence line, in any spelling: %, ％ (read as %), percent, per cent, percentile, 8/10 or
# ４/５, "out of", a score, or confidence given as a number. A count of what was done ("9 of 10 runs passed") is fine.
EVIDENCE_SCORE = re.compile(r'%|\bper[\s-]*cent|\d\s*/\s*(?:5|10|100)\b|\bout of \d|\bscore|\bconfiden(?:ce|t)\b\W*(?:(?:of|is|at|level|score)\W+)?\.?\d', re.I)
# "Verified" said on its own, as the whole phrase or as its "how": a claim with nothing behind it (D3). Judged on its
# letters alone, so Markdown marks, punctuation and spacing can't hide it ("_Verified_", "**Verified**", "Verified!").
def bare_verified(text):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', str(text or ''))).lower() == 'verified'

# The page's icons, two lists. MARKS are drawn on 24 units: the makers' own marks, only beside their agents (the README's
# Credits say whose they are and where the drawings come from), and Claude's sparkle, a plain four-point star of
# Supersteward's own, never Claude's logo. ICONS are all Phosphor's (MIT, its notice in the README), each a single path on 256
# units: solid for a thing, bold for an arrow, a tick, a branch or a clock. Everything is filled in currentColor, always beside a word.
MARKS = {
    'claude': '<path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"/>',
    'codex': '<path fill-rule="evenodd" d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z"/>',
    'sparkle': '<path d="M12 2.5c.7 5.2 4.3 8.8 9.5 9.5-5.2.7-8.8 4.3-9.5 9.5-.7-5.2-4.3-8.8-9.5-9.5 5.2-.7 8.8-4.3 9.5-9.5z"/>',
}
ICONS = {
    'inbox': 'M208 32H48a16 16 0 0 0-16 16v160a16 16 0 0 0 16 16h160a16 16 0 0 0 16-16V48a16 16 0 0 0-16-16m0 176H48v-40h28.69L96 187.32a15.9 15.9 0 0 0 11.31 4.68h41.38a15.86 15.86 0 0 0 11.31-4.69L179.31 168H208z',
    'inbox-o': 'M208 28H48a20 20 0 0 0-20 20v160a20 20 0 0 0 20 20h160a20 20 0 0 0 20-20V48a20 20 0 0 0-20-20m-4 24v92h-24.69a19.86 19.86 0 0 0-14.14 5.86L147 168h-38l-18.17-18.14A19.86 19.86 0 0 0 76.69 144H52V52ZM52 204v-36h23l18.14 18.14a19.86 19.86 0 0 0 14.17 5.86h41.38a19.86 19.86 0 0 0 14.14-5.86L181 168h23v36Z',
    'layers': 'm220 169.09l-92 53.65l-92-53.65a8 8 0 0 0-8 13.82l96 56a8 8 0 0 0 8.06 0l96-56a8 8 0 1 0-8.06-13.82M0 0m220 121.09l-92 53.65l-92-53.65a8 8 0 0 0-8 13.82l96 56a8 8 0 0 0 8.06 0l96-56a8 8 0 1 0-8.06-13.82M0 0m28 86.91l96 56a8 8 0 0 0 8.06 0l96-56a8 8 0 0 0 0-13.82l-96-56a8 8 0 0 0-8.06 0l-96 56a8 8 0 0 0 0 13.82',
    'layers-o': 'M234.36 170a12 12 0 0 1-4.36 16.37l-96 56a12 12 0 0 1-12.1 0l-96-56a12 12 0 0 1 12.09-20.74l90 52.48L218 165.63a12 12 0 0 1 16.36 4.37M218 117.63l-90 52.48l-89.95-52.48A12 12 0 0 0 26 138.37l96 56a12 12 0 0 0 12.1 0l96-56a12 12 0 0 0-12.1-20.74M20 80a12 12 0 0 1 6-10.37l96-56a12.06 12.06 0 0 1 12.1 0l96 56a12 12 0 0 1 0 20.74l-96 56a12 12 0 0 1-12.1 0l-96-56A12 12 0 0 1 20 80m35.82 0L128 122.11L200.18 80L128 37.89Z',
    'bars': 'M48 40v176a8 8 0 0 1-16 0V40a8 8 0 0 1 16 0m32 80h96a16 16 0 0 0 16-16V64a16 16 0 0 0-16-16H80a16 16 0 0 0-16 16v40a16 16 0 0 0 16 16m136 16H80a16 16 0 0 0-16 16v40a16 16 0 0 0 16 16h136a16 16 0 0 0 16-16v-40a16 16 0 0 0-16-16',
    'gauge': 'M240 152v24a16 16 0 0 1-16 16H115.93a4 4 0 0 1-3.24-6.35L174.27 101a8.21 8.21 0 0 0-1.37-11.3a8 8 0 0 0-11.37 1.61l-72 99.06a4 4 0 0 1-3.28 1.63H32a16 16 0 0 1-16-16v-22.87c0-1.79 0-3.57.13-5.33a4 4 0 0 1 4-3.8H48a8 8 0 0 0 8-8.53a8.17 8.17 0 0 0-8.27-7.47H23.92a4 4 0 0 1-3.87-5c12-43.84 49.66-77.13 95.52-82.28a4 4 0 0 1 4.43 4V72a8 8 0 0 0 8.53 8a8.17 8.17 0 0 0 7.47-8.27V44.67a4 4 0 0 1 4.43-4a112.18 112.18 0 0 1 95.8 82.33a4 4 0 0 1-3.88 5h-24.08a8.17 8.17 0 0 0-8.25 7.47a8 8 0 0 0 8 8.53h27.92a4 4 0 0 1 4 3.86c.06 1.37.06 2.75.06 4.14',
    'bot': 'M200 48h-64V16a8 8 0 0 0-16 0v32H56a32 32 0 0 0-32 32v112a32 32 0 0 0 32 32h144a32 32 0 0 0 32-32V80a32 32 0 0 0-32-32m-28 48a12 12 0 1 1-12 12a12 12 0 0 1 12-12m-76 88H80a16 16 0 0 1 0-32h16Zm-12-64a12 12 0 1 1 12-12a12 12 0 0 1-12 12m60 64h-32v-32h32Zm32 0h-16v-32h16a16 16 0 0 1 0 32',
    'terminal': 'M216 40H40a16 16 0 0 0-16 16v144a16 16 0 0 0 16 16h176a16 16 0 0 0 16-16V56a16 16 0 0 0-16-16m-91 94.25l-40 32a8 8 0 1 1-10-12.5L107.19 128L75 102.25a8 8 0 1 1 10-12.5l40 32a8 8 0 0 1 0 12.5M176 168h-40a8 8 0 0 1 0-16h40a8 8 0 0 1 0 16',
    'window': 'M216 40H40a16 16 0 0 0-16 16v144a16 16 0 0 0 16 16h176a16 16 0 0 0 16-16V56a16 16 0 0 0-16-16M68 96a12 12 0 1 1 12-12a12 12 0 0 1-12 12m40 0a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'user': 'M230.93 220a8 8 0 0 1-6.93 4H32a8 8 0 0 1-6.92-12c15.23-26.33 38.7-45.21 66.09-54.16a72 72 0 1 1 73.66 0c27.39 8.95 50.86 27.83 66.09 54.16a8 8 0 0 1 .01 8',
    'cpu': 'M104 104h48v48h-48Zm136 48a8 8 0 0 1-8 8h-16v40a16 16 0 0 1-16 16h-40v16a8 8 0 0 1-16 0v-16h-32v16a8 8 0 0 1-16 0v-16H56a16 16 0 0 1-16-16v-40H24a8 8 0 0 1 0-16h16v-32H24a8 8 0 0 1 0-16h16V56a16 16 0 0 1 16-16h40V24a8 8 0 0 1 16 0v16h32V24a8 8 0 0 1 16 0v16h40a16 16 0 0 1 16 16v40h16a8 8 0 0 1 0 16h-16v32h16a8 8 0 0 1 8 8m-72-56a8 8 0 0 0-8-8H96a8 8 0 0 0-8 8v64a8 8 0 0 0 8 8h64a8 8 0 0 0 8-8Z',
    'laptop': 'M232 168h-8V72a24 24 0 0 0-24-24H56a24 24 0 0 0-24 24v96h-8a8 8 0 0 0-8 8v16a24 24 0 0 0 24 24h176a24 24 0 0 0 24-24v-16a8 8 0 0 0-8-8M112 72h32a8 8 0 0 1 0 16h-32a8 8 0 0 1 0-16m112 120a8 8 0 0 1-8 8H40a8 8 0 0 1-8-8v-8h192Z',
    'cloud': 'M160.06 40a88.1 88.1 0 0 0-78.77 48.67A87.5 87.5 0 0 0 72 127.73a8.18 8.18 0 0 1-7.43 8.27a8 8 0 0 1-8.57-8a103.7 103.7 0 0 1 5.34-32.92a4 4 0 0 0-4.75-5.18A64.09 64.09 0 0 0 8 152c0 35.19 29.75 64 65 64h87a88.09 88.09 0 0 0 87.93-91.48C246.11 77.54 207.07 40 160.06 40',
    'pr': 'M108 64a36 36 0 1 0-48 33.94v60.12a36 36 0 1 0 24 0V97.94A36.07 36.07 0 0 0 108 64M72 52a12 12 0 1 1-12 12a12 12 0 0 1 12-12m0 152a12 12 0 1 1 12-12a12 12 0 0 1-12 12m140-45.94v-47.43a27.8 27.8 0 0 0-8.2-19.8L173 60h19a12 12 0 0 0 0-24h-48a12 12 0 0 0-12 12v48a12 12 0 0 0 24 0V77l30.83 30.83a4 4 0 0 1 1.17 2.83v47.43a36 36 0 1 0 24 0ZM200 204a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'pr-closed': 'M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24m37.66 130.34a8 8 0 0 1-11.32 11.32L128 139.31l-26.34 26.35a8 8 0 0 1-11.32-11.32L116.69 128l-26.35-26.34a8 8 0 0 1 11.32-11.32L128 116.69l26.34-26.35a8 8 0 0 1 11.32 11.32L139.31 128Z',
    'merge': 'M208 108a36.05 36.05 0 0 0-33.38 22.54l-39-5.57a4 4 0 0 1-2.47-1.35l-32.6-38.09A36 36 0 1 0 68 89.94v76.12a36 36 0 1 0 24 0v-53.62l23 26.8a28 28 0 0 0 17.3 9.49l41.34 5.91A36 36 0 1 0 208 108M80 44a12 12 0 1 1-12 12a12 12 0 0 1 12-12m0 168a12 12 0 1 1 12-12a12 12 0 0 1-12 12m128-56a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'branch': 'M236 64a36 36 0 1 0-48 33.94V112a4 4 0 0 1-4 4H96a28 28 0 0 0-4 .29V97.94a36 36 0 1 0-24 0v60.12a36 36 0 1 0 24 0V144a4 4 0 0 1 4-4h88a28 28 0 0 0 28-28V97.94A36.07 36.07 0 0 0 236 64M80 52a12 12 0 1 1-12 12a12 12 0 0 1 12-12m0 152a12 12 0 1 1 12-12a12 12 0 0 1-12 12M200 76a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'commit': 'M244 116h-57.21a60 60 0 0 0-117.58 0H12a12 12 0 0 0 0 24h57.21a60 60 0 0 0 117.58 0H244a12 12 0 0 0 0-24m-116 48a36 36 0 1 1 36-36a36 36 0 0 1-36 36',
    'dashed': 'M92.38 38.05A12 12 0 0 1 101 23.42a108 108 0 0 1 54 0a12 12 0 1 1-6 23.23a84.1 84.1 0 0 0-42 0a12 12 0 0 1-14.62-8.6M50.94 52.34a108.1 108.1 0 0 0-27 46.76a12 12 0 0 0 8.37 14.77a12.2 12.2 0 0 0 3.2.43a12 12 0 0 0 11.56-8.8a84 84 0 0 1 21-36.35a12 12 0 1 0-17.13-16.81m-3.88 98.14a12 12 0 0 0-23.12 6.42a108 108 0 0 0 27 46.78A12 12 0 0 0 68 186.85a84 84 0 0 1-20.94-36.37M149 209.35a84 84 0 0 1-42 0a12 12 0 1 0-6 23.23a108 108 0 0 0 54 0a12 12 0 1 0-6-23.23m74.72-67.22A12 12 0 0 0 209 150.5a84 84 0 0 1-21 36.35a12 12 0 0 0 17.12 16.82a108.2 108.2 0 0 0 27-46.77a12 12 0 0 0-8.41-14.77Zm-14.77-36.61a12 12 0 0 0 23.12-6.42a108 108 0 0 0-27-46.78A12 12 0 1 0 188 69.15a84 84 0 0 1 20.94 36.37Z',
    'check': 'm232.49 80.49l-128 128a12 12 0 0 1-17 0l-56-56a12 12 0 1 1 17-17L96 183L215.51 63.51a12 12 0 0 1 17 17Z',
    'x': 'M208.49 191.51a12 12 0 0 1-17 17L128 145l-63.51 63.49a12 12 0 0 1-17-17L111 128L47.51 64.49a12 12 0 0 1 17-17L128 111l63.51-63.52a12 12 0 0 1 17 17L145 128Z',
    'scan': 'M232.49 215.51L185 168a92.12 92.12 0 1 0-17 17l47.53 47.54a12 12 0 0 0 17-17ZM44 112a68 68 0 1 1 68 68a68.07 68.07 0 0 1-68-68',
    'split': 'M120 161.94v65.34a4 4 0 0 1-4.46 4a104.28 104.28 0 0 1-84-64.5a4 4 0 0 1 2.69-5.34l63.09-16.94a4 4 0 0 1 4.35 1.66a32.25 32.25 0 0 0 15.59 12a4 4 0 0 1 2.74 3.78M128.06 24a8 8 0 0 0-8.06 8v56a7.94 7.94 0 0 0 7.87 8a32 32 0 0 1 10.86 62.15a4 4 0 0 0-2.73 3.79v65.34a4 4 0 0 0 4.45 4A104 104 0 0 0 128.06 24m-32 101.49a32 32 0 0 1 4.15-13.42V112a8 8 0 0 0-.57-8.87a8.4 8.4 0 0 0-2.46-2.13L48.85 73.06A8 8 0 0 0 37.92 76A104.12 104.12 0 0 0 25 142.68a4 4 0 0 0 5 3.32l63.22-17a3.94 3.94 0 0 0 2.88-3.51Z',
    'clock': 'M128 20a108 108 0 1 0 108 108A108.12 108.12 0 0 0 128 20m0 192a84 84 0 1 1 84-84a84.09 84.09 0 0 1-84 84m68-84a12 12 0 0 1-12 12h-56a12 12 0 0 1-12-12V72a12 12 0 0 1 24 0v44h44a12 12 0 0 1 12 12',
    'timer': 'M128 44a96 96 0 1 0 96 96a96.11 96.11 0 0 0-96-96m0 168a72 72 0 1 1 72-72a72.08 72.08 0 0 1-72 72m36.49-112.49a12 12 0 0 1 0 17l-28 28a12 12 0 0 1-17-17l28-28a12 12 0 0 1 17 0M92 16a12 12 0 0 1 12-12h48a12 12 0 0 1 0 24h-48a12 12 0 0 1-12-12',
    'coins': 'M184 89.57V84c0-25.08-37.83-44-88-44S8 58.92 8 84v40c0 20.89 26.25 37.49 64 42.46V172c0 25.08 37.83 44 88 44s88-18.92 88-44v-40c0-20.7-25.42-37.32-64-42.43m-128 57.3C36.41 141.4 24 132.39 24 124v-14.07c8.16 5.78 19.09 10.44 32 13.57Zm80-23.37c12.91-3.13 23.84-7.79 32-13.57V124c0 8.39-12.41 17.4-32 22.87Zm-16 71.37c-19.59-5.47-32-14.48-32-22.87v-4.17c2.63.1 5.29.17 8 .17c3.88 0 7.67-.13 11.39-.35a122 122 0 0 0 12.61 3.76Zm0-44.62A163 163 0 0 1 96 152a163 163 0 0 1-24-1.75v-23.79A184 184 0 0 0 96 128a184 184 0 0 0 24-1.54Zm64 48a165.5 165.5 0 0 1-48 0V174.4a179.5 179.5 0 0 0 24 1.6a184 184 0 0 0 24-1.54ZM232 172c0 8.39-12.41 17.4-32 22.87V171.5c12.91-3.13 23.84-7.79 32-13.57Z',
    'tag': 'M243.31 136L144 36.69A15.86 15.86 0 0 0 132.69 32H40a8 8 0 0 0-8 8v92.69A15.86 15.86 0 0 0 36.69 144L136 243.31a16 16 0 0 0 22.63 0l84.68-84.68a16 16 0 0 0 0-22.63M84 96a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'dollar': 'M152 116h-12V60h4a28 28 0 0 1 28 28a12 12 0 0 0 24 0a52.06 52.06 0 0 0-52-52h-4V24a12 12 0 0 0-24 0v12h-4a52 52 0 0 0 0 104h4v56h-12a28 28 0 0 1-28-28a12 12 0 0 0-24 0a52.06 52.06 0 0 0 52 52h12v12a12 12 0 0 0 24 0v-12h12a52 52 0 0 0 0-104m-40 0a28 28 0 0 1 0-56h4v56Zm40 80h-12v-56h12a28 28 0 0 1 0 56',
    'seal': 'M225.86 102.82c-3.77-3.94-7.67-8-9.14-11.57c-1.36-3.27-1.44-8.69-1.52-13.94c-.15-9.76-.31-20.82-8-28.51s-18.75-7.85-28.51-8c-5.25-.08-10.67-.16-13.94-1.52c-3.56-1.47-7.63-5.37-11.57-9.14C146.28 23.51 138.44 16 128 16s-18.27 7.51-25.18 14.14c-3.94 3.77-8 7.67-11.57 9.14c-3.25 1.36-8.69 1.44-13.94 1.52c-9.76.15-20.82.31-28.51 8s-7.8 18.75-8 28.51c-.08 5.25-.16 10.67-1.52 13.94c-1.47 3.56-5.37 7.63-9.14 11.57C23.51 109.72 16 117.56 16 128s7.51 18.27 14.14 25.18c3.77 3.94 7.67 8 9.14 11.57c1.36 3.27 1.44 8.69 1.52 13.94c.15 9.76.31 20.82 8 28.51s18.75 7.85 28.51 8c5.25.08 10.67.16 13.94 1.52c3.56 1.47 7.63 5.37 11.57 9.14c6.9 6.63 14.74 14.14 25.18 14.14s18.27-7.51 25.18-14.14c3.94-3.77 8-7.67 11.57-9.14c3.27-1.36 8.69-1.44 13.94-1.52c9.76-.15 20.82-.31 28.51-8s7.85-18.75 8-28.51c.08-5.25.16-10.67 1.52-13.94c1.47-3.56 5.37-7.63 9.14-11.57c6.63-6.9 14.14-14.74 14.14-25.18s-7.51-18.27-14.14-25.18m-52.2 6.84l-56 56a8 8 0 0 1-11.32 0l-24-24a8 8 0 0 1 11.32-11.32L112 148.69l50.34-50.35a8 8 0 0 1 11.32 11.32',
    'seal-x': 'M225.86 102.82c-3.77-3.94-7.67-8-9.14-11.57c-1.36-3.27-1.44-8.69-1.52-13.94c-.15-9.76-.31-20.82-8-28.51s-18.75-7.85-28.51-8c-5.25-.08-10.67-.16-13.94-1.52c-3.56-1.47-7.63-5.37-11.57-9.14C146.28 23.51 138.44 16 128 16s-18.27 7.51-25.18 14.14c-3.94 3.77-8 7.67-11.57 9.14c-3.25 1.36-8.69 1.44-13.94 1.52c-9.76.15-20.82.31-28.51 8s-7.8 18.75-8 28.51c-.08 5.25-.16 10.67-1.52 13.94c-1.47 3.56-5.37 7.63-9.14 11.57C23.51 109.72 16 117.56 16 128s7.51 18.27 14.14 25.18c3.77 3.94 7.67 8 9.14 11.57c1.36 3.27 1.44 8.69 1.52 13.94c.15 9.76.31 20.82 8 28.51s18.75 7.85 28.51 8c5.25.08 10.67.16 13.94 1.52c3.56 1.47 7.63 5.37 11.57 9.14c6.9 6.63 14.74 14.14 25.18 14.14s18.27-7.51 25.18-14.14c3.94-3.77 8-7.67 11.57-9.14c3.27-1.36 8.69-1.44 13.94-1.52c9.76-.15 20.82-.31 28.51-8s7.85-18.75 8-28.51c.08-5.25.16-10.67 1.52-13.94c1.47-3.56 5.37-7.63 9.14-11.57c6.63-6.9 14.14-14.74 14.14-25.18s-7.51-18.27-14.14-25.18M120 80a8 8 0 0 1 16 0v56a8 8 0 0 1-16 0Zm8 104a12 12 0 1 1 12-12a12 12 0 0 1-12 12',
    'memory': 'M232 56H24A16 16 0 0 0 8 72v128a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0v-16h16v16a8 8 0 0 0 16 0V72a16 16 0 0 0-16-16m-24 40v48h-64V96Zm-96 0v48H48V96Z',
    'file': 'm213.66 82.34l-56-56A8 8 0 0 0 152 24H56a16 16 0 0 0-16 16v176a16 16 0 0 0 16 16h144a16 16 0 0 0 16-16V88a8 8 0 0 0-2.34-5.66M160 176H96a8 8 0 0 1 0-16h64a8 8 0 0 1 0 16m0-32H96a8 8 0 0 1 0-16h64a8 8 0 0 1 0 16m-8-56V44l44 44Z',
    'code': 'M71.68 97.22L34.74 128l36.94 30.78a12 12 0 1 1-15.36 18.44l-48-40a12 12 0 0 1 0-18.44l48-40a12 12 0 0 1 15.36 18.44m176 21.56l-48-40a12 12 0 1 0-15.36 18.44L221.26 128l-36.94 30.78a12 12 0 1 0 15.36 18.44l48-40a12 12 0 0 0 0-18.44M164.1 28.72a12 12 0 0 0-15.38 7.18l-64 176a12 12 0 0 0 7.18 15.37a11.8 11.8 0 0 0 4.1.73a12 12 0 0 0 11.28-7.9l64-176a12 12 0 0 0-7.18-15.38',
    'copy': 'M216 32H88a8 8 0 0 0-8 8v40H40a8 8 0 0 0-8 8v128a8 8 0 0 0 8 8h128a8 8 0 0 0 8-8v-40h40a8 8 0 0 0 8-8V40a8 8 0 0 0-8-8m-8 128h-32V88a8 8 0 0 0-8-8H96V48h112Z',
    'note': 'M208 32H48a16 16 0 0 0-16 16v160a16 16 0 0 0 16 16h108.69a15.92 15.92 0 0 0 11.31-4.69L219.31 168a15.92 15.92 0 0 0 4.69-11.31V48a16 16 0 0 0-16-16M96 88h64a8 8 0 0 1 0 16H96a8 8 0 0 1 0-16m32 80H96a8 8 0 0 1 0-16h32a8 8 0 0 1 0 16m-32-32a8 8 0 0 1 0-16h64a8 8 0 0 1 0 16Zm64 68.69V160h44.7Z',
    'mic': 'M80 128V64a48 48 0 0 1 96 0v64a48 48 0 0 1-96 0m128 0a8 8 0 0 0-16 0a64 64 0 0 1-128 0a8 8 0 0 0-16 0a80.11 80.11 0 0 0 72 79.6V240a8 8 0 0 0 16 0v-32.4a80.11 80.11 0 0 0 72-79.6',
    'pen': 'm227.31 73.37l-44.68-44.69a16 16 0 0 0-22.63 0L36.69 152A15.86 15.86 0 0 0 32 163.31V208a16 16 0 0 0 16 16h44.69a15.86 15.86 0 0 0 11.31-4.69L227.31 96a16 16 0 0 0 0-22.63M192 108.68L147.31 64l24-24L216 84.68Z',
    'wand': 'M248 152a8 8 0 0 1-8 8h-16v16a8 8 0 0 1-16 0v-16h-16a8 8 0 0 1 0-16h16v-16a8 8 0 0 1 16 0v16h16a8 8 0 0 1 8 8M56 72h16v16a8 8 0 0 0 16 0V72h16a8 8 0 0 0 0-16H88V40a8 8 0 0 0-16 0v16H56a8 8 0 0 0 0 16m128 120h-8v-8a8 8 0 0 0-16 0v8h-8a8 8 0 0 0 0 16h8v8a8 8 0 0 0 16 0v-8h8a8 8 0 0 0 0-16m35.31-112L80 219.31a16 16 0 0 1-22.62 0l-20.7-20.68a16 16 0 0 1 0-22.63L176 36.69a16 16 0 0 1 22.63 0l20.68 20.68a16 16 0 0 1 0 22.63M208 68.69L187.31 48l-32 32L176 100.69Z',
    'send': 'M208.49 120.49a12 12 0 0 1-17 0L140 69v147a12 12 0 0 1-24 0V69l-51.51 51.49a12 12 0 0 1-17-17l72-72a12 12 0 0 1 17 0l72 72a12 12 0 0 1 0 17',
    'out': 'M204 64v104a12 12 0 0 1-24 0V93L72.49 200.49a12 12 0 0 1-17-17L163 76H88a12 12 0 0 1 0-24h104a12 12 0 0 1 12 12',
    'more-room': 'M220 48v48a12 12 0 0 1-24 0V77l-39.51 39.52a12 12 0 0 1-17-17L179 60h-19a12 12 0 0 1 0-24h48a12 12 0 0 1 12 12M99.51 139.51L60 179v-19a12 12 0 0 0-24 0v48a12 12 0 0 0 12 12h48a12 12 0 0 0 0-24H77l39.52-39.51a12 12 0 0 0-17-17Z',
    'less-room': 'M216.49 56.48L177 96h19a12 12 0 0 1 0 24h-48a12 12 0 0 1-12-12V60a12 12 0 0 1 24 0v19l39.51-39.52a12 12 0 0 1 17 17ZM108 136H60a12 12 0 0 0 0 24h19l-39.49 39.51a12 12 0 0 0 17 17L96 177v19a12 12 0 0 0 24 0v-48a12 12 0 0 0-12-12',
    'chev': 'm184.49 136.49l-80 80a12 12 0 0 1-17-17L159 128L87.51 56.49a12 12 0 1 1 17-17l80 80a12 12 0 0 1-.02 17',
    'down': 'm216.49 104.49l-80 80a12 12 0 0 1-17 0l-80-80a12 12 0 0 1 17-17L128 159l71.51-71.52a12 12 0 0 1 17 17Z',
    'prev': 'M168.49 199.51a12 12 0 0 1-17 17l-80-80a12 12 0 0 1 0-17l80-80a12 12 0 0 1 17 17L97 128Z',
    # One frame back and forward: a filled arrow against a bar, so they are never taken for the arrows between options.
    'stepback': 'M148 60.4v135.2a12 12 0 0 1-19.4 9.4L42.8 137.4a12 12 0 0 1 0-18.8L128.600 51a12 12 0 0 1 19.4 9.4Zm36-12.400a12 12 0 0 1 12 12v136a12 12 0 0 1-24 0V60a12 12 0 0 1 12-12Z',
    'stepon': 'M108 60.4v135.2a12 12 0 0 0 19.4 9.4l85.800-67.600a12 12 0 0 0 0-18.8L127.400 51a12 12 0 0 0-19.4 9.4ZM72 48a12 12 0 0 0-12 12v136a12 12 0 0 0 24 0V60a12 12 0 0 0-12-12Z',
    'undo': 'M236 144a68.07 68.07 0 0 1-68 68H80a12 12 0 0 1 0-24h88a44 44 0 0 0 0-88H61l27.52 27.51a12 12 0 0 1-17 17l-48-48a12 12 0 0 1 0-17l48-48a12 12 0 1 1 17 17L61 76h107a68.08 68.08 0 0 1 68 68',
    'lock': 'M208 80h-32V56a48 48 0 0 0-96 0v24H48a16 16 0 0 0-16 16v112a16 16 0 0 0 16 16h160a16 16 0 0 0 16-16V96a16 16 0 0 0-16-16M96 56a32 32 0 0 1 64 0v24H96Z',
    'flask': 'M221.69 199.77L160 96.92V40h8a8 8 0 0 0 0-16H88a8 8 0 0 0 0 16h8v56.92L34.31 199.77A16 16 0 0 0 48 224h160a16 16 0 0 0 13.72-24.23Zm-90.08-42.91c-15.91-8.05-31.05-12.32-45.22-12.81l24.47-40.8a7.93 7.93 0 0 0 1.14-4.11V40h32v59.14a7.93 7.93 0 0 0 1.14 4.11L183.36 167c-11.96 2.34-29.07 1.34-51.75-10.14',
    'shield': 'M208 40H48a16 16 0 0 0-16 16v56c0 52.72 25.52 84.67 46.93 102.19c23.06 18.86 46 25.26 47 25.53a8 8 0 0 0 4.2 0c1-.27 23.91-6.67 47-25.53C198.48 196.67 224 164.72 224 112V56a16 16 0 0 0-16-16m-34.32 69.66l-56 56a8 8 0 0 1-11.32 0l-24-24a8 8 0 0 1 11.32-11.32L112 148.69l50.34-50.35a8 8 0 0 1 11.32 11.32Z',
    'list-checks': 'M228 128a12 12 0 0 1-12 12h-88a12 12 0 0 1 0-24h88a12 12 0 0 1 12 12M128 76h88a12 12 0 0 0 0-24h-88a12 12 0 0 0 0 24m88 104h-88a12 12 0 0 0 0 24h88a12 12 0 0 0 0-24M79.51 39.51L56 63l-7.51-7.52a12 12 0 0 0-17 17l16 16a12 12 0 0 0 17 0l32-32a12 12 0 0 0-17-17Zm0 64L56 127l-7.51-7.52a12 12 0 1 0-17 17l16 16a12 12 0 0 0 17 0l32-32a12 12 0 0 0-17-17Zm0 64L56 191l-7.51-7.52a12 12 0 1 0-17 17l16 16a12 12 0 0 0 17 0l32-32a12 12 0 0 0-17-17Z',
    'reopen': 'M228 128a100 100 0 0 1-98.66 100H128a99.4 99.4 0 0 1-68.62-27.29a12 12 0 0 1 16.48-17.45a76 76 0 1 0-1.57-109c-.13.13-.25.25-.39.37L54.89 92H72a12 12 0 0 1 0 24H24a12 12 0 0 1-12-12V56a12 12 0 0 1 24 0v20.72l21.48-19.66A100 100 0 0 1 228 128',
    'repeat': 'M20 128a76.08 76.08 0 0 1 76-76h99l-3.52-3.51a12 12 0 1 1 17-17l24 24a12 12 0 0 1 0 17l-24 24a12 12 0 0 1-17-17L195 76H96a52.06 52.06 0 0 0-52 52a12 12 0 0 1-24 0m204-12a12 12 0 0 0-12 12a52.06 52.06 0 0 1-52 52H61l3.52-3.51a12 12 0 1 0-17-17l-24 24a12 12 0 0 0 0 17l24 24a12 12 0 1 0 17-17L61 204h99a76.08 76.08 0 0 0 76-76a12 12 0 0 0-12-12',
    'calls': 'M231.4 44.34v.15l-58.2 191.94a15.88 15.88 0 0 1-14 11.51q-.69.06-1.38.06a15.86 15.86 0 0 1-14.42-9.15l-36.4-74.7a4 4 0 0 1 .77-4.58l57.92-57.92a8 8 0 0 0-11.31-11.31l-57.95 57.92a4 4 0 0 1-4.58.77l-74.77-36.39a16 16 0 0 1 2.49-29.8l191.94-58.2h.15a16 16 0 0 1 19.74 19.7',
    'next': 'm232.49 160.49l-48 48a12 12 0 0 1-17-17L195 164h-67A108.12 108.12 0 0 1 20 56a12 12 0 0 1 24 0a84.09 84.09 0 0 0 84 84h67l-27.52-27.51a12 12 0 0 1 17-17l48 48a12 12 0 0 1 .01 17',
    'play': 'M240 128a15.74 15.74 0 0 1-7.6 13.51L88.32 229.65a16 16 0 0 1-16.2.3A15.86 15.86 0 0 1 64 216.13V39.87a15.86 15.86 0 0 1 8.12-13.82a16 16 0 0 1 16.2.3l144.08 88.14A15.74 15.74 0 0 1 240 128',
    'eraser': 'M225 80.4L183.6 39a24 24 0 0 0-33.94 0L31 157.66a24 24 0 0 0 0 33.94l30.06 30.06a8 8 0 0 0 5.68 2.34H216a8 8 0 0 0 0-16h-84.7l93.7-93.66a24 24 0 0 0 0-33.94M213.67 103L160 156.69L107.31 104L161 50.34a8 8 0 0 1 11.32 0l41.38 41.38a8 8 0 0 1 0 11.31Z',
    'arrow-in': 'M228 144v64a12 12 0 0 1-12 12H40a12 12 0 0 1-12-12v-64a12 12 0 0 1 24 0v52h152v-52a12 12 0 0 1 24 0m-108.49 8.49a12 12 0 0 0 17 0l40-40a12 12 0 0 0-17-17L140 115V32a12 12 0 0 0-24 0v83L96.49 95.51a12 12 0 0 0-17 17Z',
    'arrow-out': 'M228 144v64a12 12 0 0 1-12 12H40a12 12 0 0 1-12-12v-64a12 12 0 0 1 24 0v52h152v-52a12 12 0 0 1 24 0M96.49 80.49L116 61v83a12 12 0 0 0 24 0V61l19.51 19.52a12 12 0 1 0 17-17l-40-40a12 12 0 0 0-17 0l-40 40a12 12 0 1 0 17 17Z',
    'sun': 'M120 40V16a8 8 0 0 1 16 0v24a8 8 0 0 1-16 0m8 24a64 64 0 1 0 64 64a64.07 64.07 0 0 0-64-64m-69.66 5.66a8 8 0 0 0 11.32-11.32l-16-16a8 8 0 0 0-11.32 11.32Zm0 116.68l-16 16a8 8 0 0 0 11.32 11.32l16-16a8 8 0 0 0-11.32-11.32M192 72a8 8 0 0 0 5.66-2.34l16-16a8 8 0 0 0-11.32-11.32l-16 16A8 8 0 0 0 192 72m5.66 114.34a8 8 0 0 0-11.32 11.32l16 16a8 8 0 0 0 11.32-11.32ZM48 128a8 8 0 0 0-8-8H16a8 8 0 0 0 0 16h24a8 8 0 0 0 8-8m80 80a8 8 0 0 0-8 8v24a8 8 0 0 0 16 0v-24a8 8 0 0 0-8-8m112-88h-24a8 8 0 0 0 0 16h24a8 8 0 0 0 0-16',
    'moon': 'M235.54 150.21a104.84 104.84 0 0 1-37 52.91A104 104 0 0 1 32 120a103.1 103.1 0 0 1 20.88-62.52a104.84 104.84 0 0 1 52.91-37a8 8 0 0 1 10 10a88.08 88.08 0 0 0 109.8 109.8a8 8 0 0 1 10 10Z',
    'pause': 'M216 48v160a16 16 0 0 1-16 16h-40a16 16 0 0 1-16-16V48a16 16 0 0 1 16-16h40a16 16 0 0 1 16 16M96 32H56a16 16 0 0 0-16 16v160a16 16 0 0 0 16 16h40a16 16 0 0 0 16-16V48a16 16 0 0 0-16-16',
    'stop': 'M216 56v144a16 16 0 0 1-16 16H56a16 16 0 0 1-16-16V56a16 16 0 0 1 16-16h144a16 16 0 0 1 16 16',
    'up': 'M215.39 163.06A8 8 0 0 1 208 168H48a8 8 0 0 1-5.66-13.66l80-80a8 8 0 0 1 11.32 0l80 80a8 8 0 0 1 1.73 8.72',
}
# Status glyphs, Supersteward's own (g-<shape>, 16 units, 1.5 px): one per state, coloured by the state, used everywhere
# that state shows. The ring fills as a thing moves along: empty (open), half (in progress, answered), three quarters
# (being checked), a full disc with a check (done, settled). Sent is the whole ring with a plain check: gone, not yet
# answered. Needs you has a dot at its centre, Stuck an exclamation mark, You answered an arrow, Not checked a dashed ring round its check, Decide later a clock, None of these a slash (each filled
# once pressed).
GLYPHS = {
    'ring': '<circle cx="8" cy="8" r="6.25"/>',
    'needs': '<circle cx="8" cy="8" r="6.25"/><circle cx="8" cy="8" r="2.6" fill="currentColor" stroke="none"/>',
    'half': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.25a3.75 3.75 0 0 1 0 7.5z" fill="currentColor" stroke="none"/>',
    'three': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.25a3.75 3.75 0 1 1-3.75 3.75H8z" fill="currentColor" stroke="none"/>',
    'sent': '<circle cx="8" cy="8" r="6.25"/><path d="m5.3 8.2 1.85 1.85 3.55-3.8"/>',
    'done': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="m5.1 8.2 1.95 1.95 3.85-4.1" stroke="#fff" stroke-width="1.6"/>',
    'stuck': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M8 4.6v4.1" stroke="#fff" stroke-width="1.7"/><circle cx="8" cy="11.2" r="1" fill="#fff" stroke="none"/>',
    'unchecked': '<circle cx="8" cy="8" r="6.25" stroke-dasharray="2.75 2.16" stroke-linecap="butt"/><path d="m5.4 8.15 1.75 1.75 3.35-3.6"/>',
    'later': '<circle cx="8" cy="8" r="6.25"/><path d="M8 5v3.2l2.1 1.3"/>',
    'none': '<circle cx="8" cy="8" r="6.25"/><path d="M3.6 12.4l8.8-8.8"/>',
    # Pressed, None of these and Decide later fill: a disc in ink with the mark cut out in the page colour (--g-on).
    'later-on': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M8 4.7v3.6l2.3 1.4" style="stroke:var(--g-on,#fff)" stroke-width="1.6"/>',
    # Nothing to answer: a card that only informs.
    'info': '<circle cx="8" cy="8" r="6.25"/><path d="M8 7.4v3.6"/><circle cx="8" cy="5" r="1" fill="currentColor" stroke="none"/>',
    # You answered: the ring with an arrow, on its way to the agent (never the check of a thing that is done).
    'given': '<circle cx="8" cy="8" r="6.25"/><path d="M5 8h5.7M8.5 5.7 10.8 8l-2.3 2.3"/>',
    # Dropped: the ring with a bar, stopped and kept (never None of these's slash).
    'dropped': '<circle cx="8" cy="8" r="6.25"/><path d="M5 8h6"/>',
    'none-on': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M4.8 11.2l6.4-6.4" style="stroke:var(--g-on,#fff)" stroke-width="1.6"/>',
    'box': '<rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.25"/>',
    'box-on': '<rect x="1" y="1" width="14" height="14" rx="4" fill="currentColor" stroke="none"/><path d="m4.6 8.2 2.2 2.2 4.6-4.8" stroke="#fff" stroke-width="1.7"/>',
}


def sprite():
    """The icons and glyphs, once, as symbols the page draws with <use>."""
    icons = ''.join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v}</symbol>' for k, v in MARKS.items())
    icons += ''.join(f'<symbol id="i-{k}" viewBox="0 0 256 256"><path d="{v}"/></symbol>' for k, v in ICONS.items())
    glyphs = ''.join(f'<symbol id="g-{k}" viewBox="0 0 16 16">{v}</symbol>' for k, v in GLYPHS.items())
    return f'<svg class="sprite" aria-hidden="true" focusable="false">{icons}{glyphs}</svg>'


def icon(name, cls=''):
    return f'<svg class="i{" " + cls if cls else ""}" aria-hidden="true"><use href="#i-{name}"/></svg>'


# ---------------------------------------------------------------- small helpers

class Problems:
    """Collects every problem before failing, so one run lists them all."""
    def __init__(self):
        self.errors, self.warnings = [], []

    def error(self, msg):
        self.errors.append(msg)

    def warn(self, msg):
        self.warnings.append(msg)

    def stop_if_any(self, what='BUILD FAILED'):
        for w in self.warnings:
            print('warning: ' + w)
        self.warnings = []                     # said once, however many times a command stops to look
        if self.errors:
            print(f'{what}: {len(self.errors)} problem{"s" if len(self.errors) != 1 else ""}')
            for e in self.errors:
                print('  - ' + e)
            sys.exit(1)


def die(msg, code=2):
    """Stops: 2 when the command couldn't run or was used wrongly, 1 when it ran and the answer is no."""
    print('error: ' + msg)
    sys.exit(code)


def money_dec(value, what='money', positive=False):
    """A USD amount or budget as an exact Decimal: finite, not negative (and above zero when positive)."""
    if isinstance(value, bool) or value is None:
        raise ValueError(f'{what} must be a number')
    try:
        d = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f'{what} must be a number')
    if not d.is_finite() or d < 0 or (positive and d <= 0):
        raise ValueError(f'{what} must be a positive number' if positive else f'{what} must be a number of 0 or more')
    return d


def money_json(d):
    """A Decimal money amount as a JSON number (compatible with the page and old files; exact decimal text for cents)."""
    return float(d)


def money_arg(text):
    try:
        return money_dec(text, '--usd')
    except ValueError as e:
        raise argparse.ArgumentTypeError(str(e))


def cents(d):
    """Money to the cent, half up: the one amount a round saves and every surface compares."""
    return d.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def money_text(d):
    """Dollars to the cent, half up, as round_record saves them (a float is read by its shortest decimal)."""
    d = d if isinstance(d, Decimal) else Decimal(str(d))
    return f'${d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)}'


def read_json(path, what):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        die(f'{what} is missing: {path}')
    except json.JSONDecodeError as e:
        die(f'{what} is not valid JSON ({path}, line {e.lineno}): {e.msg}')


def json_text(data):
    return json.dumps(data, ensure_ascii=False, indent=1) + '\n'


def write_json(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(json_text(data))
    os.replace(tmp, path)


def write_bytes(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)


def sha1(path):
    h = hashlib.sha1()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def now_iso():
    return dt.datetime.now().astimezone().isoformat(timespec='minutes')


def parse_time(value):
    """An ISO time, possibly followed by words ("2026-12-11T11:57Z (answers read)"); None if there is none."""
    if not value or not isinstance(value, str):
        return None
    m = re.match(r'\s*(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)', value)
    if not m:
        return None
    text = re.sub(r'([+-]\d\d)(\d\d)$', r'\1:\2', m.group(1).replace('Z', '+00:00'))   # +0100 → +01:00 for Python < 3.11
    try:
        t = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    return t if t.tzinfo else t.astimezone()


def install_ffmpeg():
    """How to install ffmpeg on this computer, in one command (supersteward.py doctor says the same)."""
    mac, linux = sys.platform == 'darwin', sys.platform.startswith('linux')
    return 'brew install ffmpeg' if mac else 'sudo apt install ffmpeg' if linux else 'winget install ffmpeg'


def need_tools(*tools):
    missing = [t for t in tools if not shutil.which(t)]
    if missing:
        die(f'{" and ".join(missing)} not found on PATH. Install ffmpeg (it brings ffprobe): {install_ffmpeg()} '
            '(or see https://ffmpeg.org/download.html)')


def run(cmd):
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError((out.stderr or out.stdout or '').strip().splitlines()[-1] if (out.stderr or out.stdout) else 'failed')
    return out.stdout


def show(path):
    """A path for messages: relative when that's shorter, else absolute."""
    rel = os.path.relpath(path)
    return path if rel.startswith('..') else rel


def esc(text):
    return html.escape(str(text or ''), quote=True)


def inside(base, rel):
    """The absolute path of rel under base, or None when rel leaves base."""
    if not isinstance(rel, str) or not rel or rel.startswith(('/', '\\')) or '\\' in rel:
        return None
    full = os.path.normpath(os.path.join(base, rel))
    return full if full.startswith(os.path.abspath(base) + os.sep) else None


# ---------------------------------------------------------------- media probing

def probe(path):
    out = run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
               'stream=codec_name,pix_fmt,width,height,avg_frame_rate:stream_side_data=rotation:format=duration,format_name',
               '-of', 'json', path])
    data = json.loads(out)
    stream = (data.get('streams') or [{}])[0]
    rotation = 0
    for sd in stream.get('side_data_list') or []:
        if 'rotation' in sd:
            rotation = int(float(sd['rotation']))
    fmt = data.get('format') or {}
    return {'codec': stream.get('codec_name'), 'pix_fmt': stream.get('pix_fmt'), 'w': int(stream.get('width') or 0),
            'h': int(stream.get('height') or 0), 'fps': stream.get('avg_frame_rate'), 'rotation': rotation,
            'duration': float(fmt.get('duration') or 0), 'format': fmt.get('format_name') or ''}


def fast_start(path):
    """True when the MP4's index (moov) comes before its data (mdat), so a film starts playing at once."""
    order = []
    with open(path, 'rb') as f:
        while len(order) < 64:
            head = f.read(8)
            if len(head) < 8:
                break
            size, kind = int.from_bytes(head[:4], 'big'), head[4:8]
            if size == 1:
                size = int.from_bytes(f.read(8), 'big') - 8
            elif size == 0:
                order.append(kind)
                break
            if kind in (b'moov', b'mdat'):
                order.append(kind)
            if b'moov' in order and b'mdat' in order:
                break
            f.seek(size - 8, 1)
    return b'moov' in order and (b'mdat' not in order or order.index(b'moov') < order.index(b'mdat'))


def poster_for(src, at=0.25):
    suffix = '.poster.jpg' if abs(at - 0.25) < 1e-6 else f'.poster-{int(round(at * 1000))}.jpg'
    poster = re.sub(r'\.[^.]+$', suffix, src)
    if not os.path.exists(poster) or os.path.getmtime(poster) < os.path.getmtime(src):
        run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{at:.3f}', '-i', src, '-frames:v', '1', '-q:v', '3', poster])
    return poster


def flat_frame(path, at=None):
    """Whether a film's frame at `at` seconds (or a picture) is almost one flat colour, which as a film's still would look
    like an empty box: fewer than 1 in 250 of its points, the frame made 96 by 96, stand apart from its middle colour."""
    seek = [] if at is None else ['-ss', f'{at:.3f}']
    out = subprocess.run(['ffmpeg', '-loglevel', 'error', *seek, '-i', path, '-frames:v', '1', '-vf', 'scale=96:96:flags=area',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True)
    px = out.stdout
    if out.returncode or len(px) != 96 * 96 * 3:
        raise RuntimeError(out.stderr.decode('utf-8', 'replace').strip() or f'no frame at {at} s')
    mid = [sorted(px[c::3])[len(px) // 6] for c in range(3)]
    apart = sum(1 for i in range(0, len(px), 3) if any(abs(px[i + c] - mid[c]) > 10 for c in range(3)))
    return apart < 96 * 96 // 250


# ---------------------------------------------------------------- config, round, plan, costs, sources

# Sentence case, as in Claude's own interface ("Add files or photos", "Permission mode"): what a reviewer reads as a
# heading, a card title, an option, a choice or a link starts with a capital. A first word that carries a capital
# further in is a name and keeps its lowercase start (iPhone, iOS, macOS, eSIM, gRPC); so do the few names in
# LOWER_NAMES that are all lowercase. Text that starts with a digit, a symbol or a letter with no case (中文, العربية) is
# left alone.
LOWER_NAMES = {'npm', 'pnpm', 'npx'}
# A letter of its own before the label: "A: ", "A. ", "A) ", "(A) ", "A - ". The page puts the letters in their own column.
LETTER_PREFIX = re.compile(r'^(?:\(?[A-Za-z]\)|[A-Za-z]\s*[:.]|[A-Za-z]\s+[-–—])\s')
CASE_NAMES = {'Claude', 'GitHub', 'GitLab', 'Bitbucket', 'Linear', 'SwiftUI', 'Slack', 'Xcode', 'Android', 'Safari', 'Chrome',
              'Firefox', 'Figma', 'Notion', 'Supersteward', 'Heimdall', 'Python', 'JavaScript', 'TypeScript', 'React', 'Simulator', 'Dark', 'Light'}


def case_problem(text):
    """None when `text` is fine, else what is wrong with how it starts."""
    t = str(text or '').strip()
    if not t or not t[0].islower():
        return None
    first = re.split(r'[\s.,:;!?’\'"()/]', t, maxsplit=1)[0]
    if first in LOWER_NAMES or any(ch.isupper() for ch in first[1:]):
        return None
    return 'starts with a lowercase letter'


def lint_case(what, text, p, warn=False):
    """A label, title or link text: a capital first (sentence case), and no letter of its own ("A: ...": the page adds
    the letters). Several capitals through a phrase read as Title Case, which is only a warning: names are allowed."""
    t = str(text or '').strip()
    if not t:
        return
    say = p.warn if warn else p.error
    if LETTER_PREFIX.match(t):
        say(f'{what} "{t}" starts with its own letter; the page adds A, B, C beside each option. Write it without it')
        return
    if case_problem(t):
        say(f'{what} "{t}" should start with a capital: sentence case, as in Claude\'s own interface (names such as iPhone and GitHub may keep theirs)')
        return
    words = [w.strip('.,:;!?()“”"\'') for w in t.split()[1:]]
    caps = [w for w in words if len(w) > 3 and w[:1].isupper() and not w.isupper() and w not in CASE_NAMES]
    if len(caps) >= 2:
        p.warn(f'{what} "{t}" looks like Title Case; sentence case reads only the first word and names with a capital')


HEARD = ('done', 'kept', 'later', 'answer', 'ask')   # what became of each note in a "What I heard from you" list
STATUS_TAG = re.compile(r'^\[([A-Za-z-]+)(?::([^\]\s]*))?\]\s+')     # "[ask:<card id>]" names the card that answers it


def lint_line(where, text, p, cards=()):
    """A card's line reads like the rest of the page: each list item and each paragraph starts with a capital, past any
    bold or italics (a start in `code` is left alone). A status list ("What I heard from you": `- [done] **Topic.** …`)
    takes a known tag on every item, which the page shows as the row's icon, colour and word; "[ask:<card id>]" names a
    card of the round (cards), which the row leads to."""
    lists, cur, start = [], None, True
    def first(t, what):
        t = t.strip()
        if t.startswith(('>', '&gt;')):
            return      # a quote: the reviewer's words, as written
        bare = re.sub(r'^(?:\*\*|\*|__|_|\s)+', '', t)
        word = bare.split(None, 1)[0] if bare else ''
        if any(ch.isdigit() for ch in word) or re.match(r'[a-z][a-z0-9+.-]*://', bare) or re.match(r'(?:e\.g\.|i\.e\.|etc\.|vs\.|cf\.)', bare):
            return      # a version, a link or an abbreviation, not a sentence's first word
        if bare and not bare.startswith('`') and case_problem(bare):
            p.error(f'{where}: {what} "{t}" should start with a capital: sentence case, as in Claude\'s own interface (names such as iPhone and GitHub may keep theirs)')
    for raw in str(text or '').replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        m = re.match(r'^\s*([-*•]|\d{1,4}[.)])\s+(.+)$', raw)
        if m:
            numbered = m.group(1)[0].isdigit()
            if cur is None or cur[0] != numbered:
                cur = [numbered]
                lists.append(cur)
            cur.append(m.group(2))
            continue
        if not raw.strip():
            cur, start = None, True
            continue
        if cur is not None and re.match(r'^\s{2,}\S', raw):
            continue
        cur = None
        if start:
            first(raw, 'the line')
        start = False
    for numbered, *items in lists:
        tags = [STATUS_TAG.match(i) for i in items]
        if any(tags) and numbered:
            p.error(f'{where}: a list that says what became of each note is bulleted ("- [done] …"), not numbered; the page shows a numbered one as it is')
        elif any(tags):
            for i, t in zip(items, tags):
                if t and not re.match(r'\*\*\S(?:.*?\S)?\*\*', i[t.end():]):
                    p.error(f'{where}: "{i}" needs its topic in bold first, like "- [done] **The rail.** Back to the plain list."')
                if not t:
                    p.error(f'{where}: a list that says what became of each note needs a tag on every item; "{i}" has none ([done], [kept], [later], [answer] or [ask])')
                elif t.group(1) not in HEARD or (t.group(2) is not None and t.group(1) != 'ask'):
                    p.error(f'{where}: "{t.group(0).strip()}" is not a tag the page knows; use done, kept, later, answer or ask (ask:<card id> for a question with its own card)')
                elif t.group(1) == 'ask' and t.group(2) is None:
                    p.warn(f'{where}: "{i}" asks something with no card to answer it on: give it a card of its own and write [ask:<card id>]')
                elif t.group(1) == 'ask' and t.group(2) not in cards:
                    p.error(f'{where}: "{t.group(0).strip()}" names no card of this round; write the id of the card that asks it')
        for i, t in zip(items, tags):
            first(i[t.end():] if t else i, 'the list item')


def lint_owner_only(where, what, text, p):
    """What a card says an answer sets going or leads to is never a merge, push or publish."""
    if acts_for_owner(text):
        p.error(f'{where}: its {what} "{text}" would merge, push or publish. An answer on the page never sets that going: '
                f'{OWNER_ONLY_RUN}. Take it off the card, or name a step an answer can set going (like "Deploy to the '
                'test server"), and ask for the merge, push or publish in chat')
    elif OWNER_ONLY_ACTION.search(text):
        p.warn(f'{where}: {what} "{text}" names a merge, push or publish. If it would do one, take it off: an answer on the '
               f'page never sets that going, {OWNER_ONLY_RUN}')


def lint_round(cfg, rnd, p):
    """Sentence case on what the page shows as a heading, a title, an option, a choice or a link, no action that
    merges, pushes or publishes, and a suggestion (or why there is none) on every card to pick from. Only build runs it: answered and sync read the same files, and neither may ever stop an
    answer being saved."""
    lint_case('config: the title', cfg['title'], p)
    for link in cfg['links']:
        lint_case('config: link label', link['label'], p)
    if rnd['title'] != rnd['id']:
        lint_case('round.json: the round title', rnd['title'], p)
    for k, _ in UPDATE if rnd.get('update') else ():
        lint_case(f'round.json: "update" "{k}"', rnd['update'][k], p)
    for c in rnd['cards']:
        where = f'card "{c["id"]}"'
        lint_case(f'{where}: the title', c['title'], p)
        lint_owner_only(where, '"action"', c.get('action') or '', p)
        lint_line(where, c['line'], p, {x['id'] for x in rnd['cards']})
        # A card to pick from carries Claude's suggestion or says why it has none: never silently neither.
        if c['mode'] != 'none' and not c.get('approval') and not c.get('pick') and not c.get('noPick'):
            p.error(f'{where}: it has no suggestion of yours. Add "pick" and "why", or say in "noPick" why you suggest nothing, like '
                    '"A matter of taste, so it is yours to call"')
        for o in c['options']:
            lint_case(f'{where}: the label of option "{o["id"]}"', o.get('label'), p)
        for ch in c['choices']:
            lint_case(f'{where}: the label of choice "{ch["id"]}"', ch['label'], p)
        for o in c['options'] + c['choices']:
            lint_case(f'{where}: "means" of "{o["id"]}"', o.get('means'), p)
            lint_owner_only(where, f'"means" of "{o["id"]}",', o.get('means') or '', p)
        for u in c.get('unsure') or []:
            lint_case(f'{where}: the "why" of "unsure" words "{u["words"]}",', u['why'], p)
        for e in c['code']:
            lint_case(f'{where}: the label of code link "{e["path"]}"', e.get('label'), p)


# A stuck task's note that asks the reviewer for something, its code and links aside.
ASKS = re.compile(r'\?|\b(?:need|needs|needed|please|you|your|yours)\b|\bsend (?:me|us)\b', re.I)


def lint_stuck(work, p, cards=()):
    """A warning, in build and in sync (a task often gets stuck between builds): a stuck task that asks the reviewer for
    something with no card to answer it on."""
    asked = {c.get('work') for c in cards if isinstance(c, dict) and c.get('mode') != 'none'}
    for x in work.get('items') or []:
        if isinstance(x, dict) and x.get('status') == 'stuck' and x.get('id') not in asked:
            if ASKS.search(re.sub(r'`[^`]*`|https?://\S+', ' ', str(x.get('note') or ''))):
                p.warn(f'work.json: "{x.get("id")}" is stuck and its note asks you for something, but no card of this round '
                       f'belongs to it: add one with "work": "{x.get("id")}" so it can be answered')


def lint_work(work, p, cards=()):
    """Work titles and code labels in sentence case too, as warnings: work.json changes while Claude works, and a
    title's case should not stop the review page being built."""
    lint_stuck(work, p, cards)
    for x in work.get('items') or []:
        if isinstance(x, dict):
            lint_case(f'work.json: "{x.get("id")}": the title', x.get('title'), p, warn=True)
            for e in x['code'] if isinstance(x.get('code'), list) else []:
                if isinstance(e, dict):
                    lint_case(f'work.json: "{x.get("id")}": the label of code link "{e.get("path")}"', e.get('label'), p, warn=True)


def load_config(d, p):
    cfg = read_json(os.path.join(d, 'config.json'), 'config.json')
    if not isinstance(cfg, dict):
        die('config.json must be an object')
    out = {'title': cfg.get('title') or 'Supersteward', 'subtitle': cfg.get('subtitle') or '', 'lang': cfg.get('lang') or 'en',
           'links': [], 'repo': None, 'limits': {'filmMB': 16, 'stillMB': 6}, 'budgets': {},
           'allowPaths': [x for x in cfg.get('allowPaths') or [] if isinstance(x, str)] if isinstance(cfg.get('allowPaths') or [], list) else []}
    # Who reads the answers, named on a page opened with no host (a host's adapter names its own agent).
    out['agent'] = cfg.get('agent', 'Claude')
    if not short_name(out['agent']):
        p.error('config: "agent" must be a name of 1 to 40 characters, like "Codex"')
    for link in cfg.get('links') or []:
        if not (isinstance(link, dict) and link.get('label') and str(link.get('url', '')).startswith('https://')):
            p.error('config: each link needs a label and an https:// url')
            continue
        out['links'].append({'label': link['label'], 'url': link['url']})
    # Where code links open. Read from git (the origin remote) unless given here, e.g. for a folder outside the repository.
    repo = cfg.get('repo')
    if repo is not None:
        url = str((repo or {}).get('url') or '') if isinstance(repo, dict) else ''
        if not url.startswith('https://'):
            p.error('config: "repo" needs an https:// "url", like {"url": "https://github.com/you/app", "branch": "main"}')
        else:
            out['repo'] = {'url': url, 'branch': str(repo.get('branch') or '') or None}
    limits = cfg.get('limits') or {}
    for k in ('filmMB', 'stillMB'):
        if k in limits:
            try:
                out['limits'][k] = float(limits[k])
            except (TypeError, ValueError):
                p.error(f'config: limits.{k} must be a number of megabytes')
    # Optional budgets: past one, the page marks a figure Near budget, then Over budget. Without them, a figure is
    # compared with the usual (the median of the rounds or the work logged so far).
    budgets = cfg.get('budgets') or {}
    for k in ('roundHours', 'roundTokens', 'roundPoints', 'roundUsd', 'workMinutes', 'workTokens'):
        if k in budgets:
            try:
                out['budgets'][k] = money_json(money_dec(budgets[k], f'budgets.{k}', positive=True))
            except ValueError:
                p.error(f'config: budgets.{k} must be a positive number')
    return out


def round_id(r):
    rid = r.get('id')
    if not rid:
        rid = re.sub(r'[^a-z0-9]+', '-', str(r.get('title') or r.get('round') or 'round').lower()).strip('-') or 'round'
    return rid


def media_for(d, item, kind, where, cfg, p, check=True):
    """One option's media, checked: films for motion, stills for looks, formats every viewer plays."""
    src = item.get('media')
    if not src:
        p.error(f'{where}: option "{item.get("id")}" has no media')
        return None
    if not check:                                   # reading answers later: the files may be gone, the ids are enough
        there = inside(d, src)
        return {'type': 'video' if os.path.splitext(src)[1].lower() in VIDEO_EXT else 'image', 'src': src, 'w': 0, 'h': 0,
                **({'hash': sha1(there)[:12]} if there and os.path.isfile(there) else {})}
    path = inside(d, src)
    if not path:
        p.error(f'{where}: "{src}" must be a relative path inside the Supersteward folder')
        return None
    if not SAFE_PATH.match(src):
        p.error(f'{where}: "{src}" has spaces or other characters a web address would change; use letters, digits, - _ . and / only')
        return None
    if os.path.relpath(path, d).split(os.sep)[0] == 'out':
        p.error(f'{where}: "{src}" is inside out/, which each build replaces; keep media in media/')
        return None
    if not os.path.isfile(path):
        p.error(f'{where}: {src} does not exist')
        return None
    ext = os.path.splitext(src)[1].lower()
    size = os.path.getsize(path)
    if size > FILE_MAX:
        p.error(f'{where}: {src} is {size / 1e6:.0f} MB; a file can be at most 32 MiB. Shorten or shrink it with supersteward.py media')
    if ext in CONVERT_EXT:
        p.error(f'{where}: {src} is {ext[1:].upper()}, which not every viewer can open; convert it with: supersteward.py media {src}')
        return None
    if ext in VIDEO_EXT:
        if kind == 'look':
            p.error(f'{where}: {src} is a film but this card is about a look; use a still (or make the card kind "motion")')
            return None
        try:
            info = probe(path)
        except RuntimeError as e:
            p.error(f'{where}: ffprobe could not read {src}: {e}')
            return None
        if info['codec'] != 'h264':
            p.error(f'{where}: {src} is {info["codec"]}; films must be H.264 to play everywhere. Run: supersteward.py media {src}')
        if info['pix_fmt'] not in ('yuv420p', 'yuvj420p'):
            p.error(f'{where}: {src} uses {info["pix_fmt"]}; iPhones and Safari need yuv420p. Run: supersteward.py media {src}')
        if info['duration'] < 0.5:
            p.error(f'{where}: {src} is {info["duration"]:.2f} s; a motion option needs at least half a second of real motion')
        if not fast_start(path):
            p.warn(f'{where}: {src} keeps its index at the end, so it plays only once fully downloaded; supersteward.py media fixes that')
        if size > cfg['limits']['filmMB'] * 1e6:
            p.warn(f'{where}: {src} is {size / 1e6:.1f} MB; films over {cfg["limits"]["filmMB"]:g} MB are slow on a phone. Trim it or lower its size with supersteward.py media')
        w, h = info['w'], info['h']
        if abs(info['rotation']) in (90, 270):
            w, h = h, w
            p.warn(f'{where}: {src} is rotated by metadata; supersteward.py media bakes the rotation in')
        at = item.get('posterAt', 0.25)
        try:
            at = min(max(float(at), 0.0), max(info['duration'] - 0.05, 0.0))
            if flat_frame(path, at):
                if 'posterAt' in item:          # the author's moment wins
                    p.warn(f'{where}: the still of {src} at posterAt {at:g} s is almost one flat colour, so the film looks like an '
                           'empty box until it plays. Pick a moment that shows something')
                else:
                    later = (info['duration'] * i / 10 for i in range(1, 10))
                    found = None
                    for t in (t for t in later if t > at):
                        try:
                            if not flat_frame(path, t):
                                found = t
                                break
                        except RuntimeError:
                            break       # past the film's last frame: nothing later to try
                    if found is None:
                        p.warn(f'{where}: every frame tried of {src} is almost one flat colour, so its still looks like an empty box')
                    else:
                        at = found
            poster = poster_for(path, at)
        except (TypeError, ValueError):
            p.error(f'{where}: posterAt must be a number of seconds')
            return None
        except RuntimeError as e:
            p.error(f'{where}: could not make a poster for {src}: {e}')
            return None
        try:
            num, den = (float(x) for x in str(info.get('fps') or '0/1').split('/'))
            fps = round(num / den, 3) if den and num else None
        except ValueError:
            fps = None
        return {'type': 'video', 'src': src, 'hash': sha1(path)[:12], 'poster': os.path.relpath(poster, d).replace(os.sep, '/'), 'w': w, 'h': h,
                'dur': round(info['duration'], 1), **({'fps': fps} if fps and 1 <= fps <= 240 else {})}
    if ext in IMAGE_EXT:
        if kind == 'motion':
            p.error(f'{where}: {src} is a still but this card is about motion; use a film (or make the card kind "look")')
            return None
        try:
            info = probe(path)
        except RuntimeError as e:
            p.error(f'{where}: {src} is not a readable picture: {e}')
            return None
        if not (info['w'] and info['h']):
            p.error(f'{where}: {src} is not a readable picture')
            return None
        if info['codec'] not in ('mjpeg', 'png', 'webp', 'gif'):     # the name says JPEG, the file may be HEIC
            p.error(f'{where}: {src} is really {info["codec"] or "an unknown format"} inside; convert it with: supersteward.py media {src}')
            return None
        if size > cfg['limits']['stillMB'] * 1e6:
            p.warn(f'{where}: {src} is {size / 1e6:.1f} MB; stills over {cfg["limits"]["stillMB"]:g} MB load slowly. Shrink it with supersteward.py media')
        return {'type': 'image', 'src': src, 'hash': sha1(path)[:12], 'w': info['w'], 'h': info['h']}
    p.error(f'{where}: {src} has a file type the page cannot show ({ext or "none"}); use MP4 films and JPEG, PNG, WebP or GIF stills')
    return None


CODE_AT = re.compile(r'^(?P<path>[^:#]+?)(?::(?P<a>\d+)(?:-(?P<b>\d+))?|#L(?P<c>\d+)(?:-L?(?P<d>\d+))?)?$')


def parse_code(entry, where, p):
    """One place in the code: "src/list.js", "src/list.js:42", "src/list.js:40-58", or {path, line, end, label, ref}.
    Paths are relative to the repository; the page never shows one that isn't."""
    if isinstance(entry, str):
        m = CODE_AT.match(entry.strip())
        if not m:
            p.error(f'{where}: code "{entry}" should look like src/list.js:42')
            return None
        a, b = m.group('a') or m.group('c'), m.group('b') or m.group('d')
        e = {'path': m.group('path').strip(), 'line': int(a) if a else None, 'end': int(b) if b else None}
    elif isinstance(entry, dict) and isinstance(entry.get('path'), str):
        e = {'path': entry['path'].strip(), 'line': entry.get('line'), 'end': entry.get('end'),
             'label': str(entry.get('label') or '') or None, 'ref': str(entry.get('ref') or '') or None}
    else:
        p.error(f'{where}: each code entry is "path:line" or {{"path": ..., "line": ...}}')
        return None
    path = re.sub(r'^\./', '', e['path'])
    if not path or path.startswith(('/', '~')) or re.match(r'^[A-Za-z]:', path) or '\\' in path or '..' in path.split('/'):
        p.error(f'{where}: code path "{e["path"]}" must be relative to the repository, without ..')
        return None
    for k in ('line', 'end'):
        if e.get(k) is not None and not (isinstance(e[k], int) and e[k] > 0):
            p.error(f'{where}: code "{path}" has {k} {e[k]!r}; lines are whole numbers from 1')
            return None
    if e.get('end') and (not e.get('line') or e['end'] < e['line']):
        e['end'] = None
    return {k: v for k, v in {**e, 'path': path}.items() if v is not None}


def means_of(o, where, p):
    """What picking an option or choice leads to, as one short line under it ({'means': …}), or {} when it says nothing."""
    m = o.get('means')
    if m is None:
        return {}
    if not isinstance(m, str) or not m.strip() or '\n' in m or len(m.strip()) > EVIDENCE_MAX:
        p.error(f'{where}: "means" of "{o["id"]}" is one short plain line, at most {EVIDENCE_MAX} characters: what picking it leads '
                'to, like "Two more days; no note is lost"')
        return {}
    return {'means': m.strip()}


def code_of(o, where, p):
    """How a text option that is code is drawn: the file it is from, the number of its first line and the lines that changed,
    by those numbers; None where it is no code. Which changed is the card's to say; where it doesn't, mark_changes does."""
    k = o.get('code')
    if k is None:
        return None
    n = len(o['text'].strip('\n').split('\n'))
    k = {} if k is True else k
    whole = lambda v: isinstance(v, int) and not isinstance(v, bool)
    name, start = (k.get('file'), k.get('from', 1)) if isinstance(k, dict) and set(k) <= {'file', 'from', 'changed'} else (None, None)
    if not whole(start) or start < 1 or ('file' in k and not (isinstance(name, str) and name.strip() and '\n' not in name and len(name) <= FILE_NAME_MAX)):
        p.error(f'{where}: option "{o["id"]}": "code" is true, or {{"file": "src/list.css", "from": 12, "changed": [14, 15]}}: the file '
                f'(at most {FILE_NAME_MAX} characters), the number of its first line, and the lines that changed by those numbers; each can be left out')
        return None
    changed = k.get('changed')
    if changed is not None and not (isinstance(changed, list) and all(whole(x) and start <= x < start + n for x in changed)):
        p.error(f'{where}: option "{o["id"]}": "code" has "changed" as a list of its line numbers, here {start} to {start + n - 1}')
        return None
    return {**({'file': name.strip()} if name else {}), 'from': start, 'changed': None if changed is None else sorted(set(changed))}


def mark_changes(opts):
    """In each code option that doesn't say which lines changed, the lines that differ, as the page marks the words that
    differ between wordings: each is compared with the first, and the first shows what no other has."""
    codes = [o for o in opts if o.get('code')]
    if not codes:
        return
    lines, alone = [o['text'].split('\n') for o in codes], None
    for i, b in enumerate(lines[1:], 1):
        gone, new = set(), set()
        for tag, p, q, x, y in difflib.SequenceMatcher(None, lines[0], b, autojunk=False).get_opcodes():
            if tag != 'equal':
                gone |= set(range(p, q))
                new |= set(range(x, y))
        alone = gone if alone is None else alone & gone
        if codes[i]['code']['changed'] is None:
            codes[i]['code']['changed'] = [codes[i]['code']['from'] + n for n in sorted(new)]
    if codes[0]['code']['changed'] is None:
        codes[0]['code']['changed'] = [codes[0]['code']['from'] + n for n in sorted(alone or ())]


def alt_of(o, where, p, key='alt', name=''):
    """What a picture or film shows, in one plain line, for someone who can't see it ({'alt': …}), or {} when it isn't said.
    It is heard with the picture's name and is no part of the card's signature: it describes what is asked, never changes it."""
    m = o.get(key)
    if m is None:
        return {}
    if not isinstance(m, str) or not m.strip() or '\n' in m or len(m.strip()) > ALT_MAX:
        p.error(f'{where}: "{key}"{name} is one plain line of at most {ALT_MAX} characters: what the picture or film shows')
        return {}
    return {'alt': m.strip()}


def ask_alt(where, missing, p, how='"alt", one plain line on what is there and what differs'):
    """The build says which pictures nobody described: the reviewer may be listening to the page, not looking at it."""
    if missing:
        p.warn(f'{where}: nothing says what {", ".join(missing)} {"shows" if len(missing) == 1 else "show"}, so a reviewer who can’t see '
               f'it hears only a name; add {how}')


# What would split words Claude marks, or be read as a mark and vanish, once the line is drawn (page.js: md, points).
UNSURE_MARKS = re.compile(r'[*`\[\]]|~~|(?:^|[\s(])_|_(?=$|[\s.,;:!?)])|^(?:[-•>]|\d{1,4}[.)])\s')
UNSURE_ENDS = re.compile(r'[.!?…;:]["”’)]*$|[.!?…;]["”’)]*\s|\d[.)]\s')
UNSURE_LINK = re.compile(r'\[[^\]]*\]\([^)]*\)|https?://\S+')


def unsure_of(c, opts, where, p):
    """The exact words of a card Claude is unsure of, each with why ([{'words', 'why'}]), or [] when it marks none. The
    page finds the words in the card's line, or in a wording, as it draws them, so words it couldn't find or would have to
    cut in two are refused here, saying why."""
    given = c.get('unsure')
    if given is None:
        return []
    no = lambda why: p.error(f'{where}: "unsure" {why}')
    if not isinstance(given, list) or not 1 <= len(given) <= UNSURE_MOST:
        no(f'is a list of 1 to {UNSURE_MOST} doubts, like [{{"words": "two more days", "why": "An estimate: nobody has tried it"}}]; leave it out when there is none')
        return []
    line = str(c.get('line') or '')
    texts = [line] + [o['text'] for o in opts if o['type'] == 'text' and not o.get('code')]
    out, spans = [], []
    for u in given:
        words = u.get('words') if isinstance(u, dict) and set(u) <= {'words', 'why'} else None
        if not isinstance(words, str) or not words.strip() or '\n' in words or len(words.strip()) > UNSURE_MAX:
            no(f'takes "words" (exact words from the card, on one line, at most {UNSURE_MAX} characters) and "why", nothing else')
            continue
        words, why = words.strip(), u.get('why')
        if not isinstance(why, str) or not why.strip() or '\n' in why or len(why.strip()) > UNSURE_MAX:
            no(f'"{words}" needs its "why": one plain line, at most {UNSURE_MAX} characters')
            continue
        n = sum(t.count(words) for t in texts)
        if n != 1:
            no(f'"{words}": ' + (f'they are there {n} times. Take in a word or two more, so it is clear which you mean' if n else
                                 'they are not there. Give them exactly as they stand in the card\'s "line" or in a wording'))
            continue
        i = next(k for k, t in enumerate(texts) if words in t)
        a = texts[i].index(words)
        b = a + len(words)
        if i == 0 and UNSURE_MARKS.search(words):
            no(f'"{words}": give the words alone, with no Markdown marks in them (they may stand inside **bold** or `code`)')
        elif i == 0 and UNSURE_ENDS.search(words):
            no(f'"{words}": keep them inside one sentence or clause, without the mark that ends it')
        elif i == 0 and any(m.start() < b and a < m.end() for m in UNSURE_LINK.finditer(line)):
            no(f'"{words}": they are in a link, which already opens something; mark the words beside it')
        elif any(k == i and x < b and a < y for k, x, y in spans):
            no(f'"{words}": they overlap other words you marked; say both doubts in one "why"')
        else:
            spans.append((i, a, b))
            out.append({'words': words, 'why': why.strip()})
    return out if len(out) == len(given) else []


def acts_for_owner(action):
    """Whether a card's action would merge, push or publish, rather than only name something merged, pushed or published."""
    return bool(OWNER_ONLY_ACTION.search(OWNER_ONLY_MENTION.sub(' ', action)))


def load_round(d, cfg, p, check_media=True):
    path = os.path.join(d, 'round.json')
    r = read_json(path, 'round.json')
    if isinstance(r, list):
        r = {'cards': r}
    rid = round_id(r)
    if not ID.match(rid):
        p.error(f'round.json: round id "{rid}" may use letters, digits, - and _ only')
    title = r.get('title') or r.get('round') or rid
    cards_in = r.get('cards', r.get('items'))
    if not isinstance(cards_in, list):
        p.error('round.json needs "cards": a list of cards (see references/cards.md)')
        cards_in = []
    seen, cards = set(), []
    for n, c in enumerate(cards_in, 1):
        if not isinstance(c, dict):
            p.error(f'round.json: card {n} is not an object')
            continue
        cid = str(c.get('id') or '')
        where = f'card "{cid or n}"'
        if not ID.match(cid):
            p.error(f'{where}: needs an "id" of letters, digits, - and _ (at most 64)')
            continue
        if cid in seen:
            p.error(f'{where}: the id is used twice in this round')
            continue
        seen.add(cid)
        kind = c.get('kind')
        if kind not in KINDS:
            p.error(f'{where}: "kind" must be "motion" (films), "look" (stills) or "text" (wordings to compare)')
            continue
        mode = c.get('mode', 'one')
        if mode not in MODES + ('verdict',):
            p.error(f'{where}: "mode" must be one, many, none or verdict')
            continue
        if not str(c.get('title') or '').strip():
            p.error(f'{where}: needs a "title"')
        options = c.get('options') or []
        if kind == 'text' and not options:
            p.error(f'{where}: a text card shows its wordings as options, each with "text"; for a card with nothing to compare, use kind "look" with "textOnly"')
        elif not options and not str(c.get('textOnly') or '').strip():
            p.error(f'{where}: has no film or still; add options, or "textOnly": "<why there is nothing to look at>"')
        opts, opt_ids = [], set()
        for o in options:
            if not isinstance(o, dict) or not ID.match(str(o.get('id') or '')):
                p.error(f'{where}: every option needs an "id" of letters, digits, - and _')
                continue
            if o['id'] in opt_ids:
                p.error(f'{where}: option id "{o["id"]}" is used twice')
                continue
            opt_ids.add(o['id'])
            if kind == 'text':
                # A wording to pick: its words are the option, shown in the serif Claude's own words use.
                text = o.get('text')
                if o.get('alt') is not None:
                    p.error(f'{where}: option "{o["id"]}" has "alt", but words need no description; it is for pictures and films')
                elif o.get('media'):
                    p.error(f'{where}: option "{o["id"]}" has media, but a text card compares words; use kind "look" or "motion" for pictures and films')
                elif not isinstance(text, str) or not text.strip():
                    p.error(f'{where}: option "{o["id"]}" needs "text": the words to compare')
                elif len(text) > TEXT_MAX:
                    p.error(f'{where}: option "{o["id"]}" has {len(text)} characters of text; keep a wording under {TEXT_MAX} (a passage, not a document)')
                else:
                    code = code_of(o, where, p)
                    opts.append({'id': o['id'], 'label': str(o.get('label') or ''), 'type': 'text', 'text': text.strip('\n'), **means_of(o, where, p),
                                 **({'code': code} if code else {})})
                continue
            if o.get('code') is not None:
                p.error(f'{where}: option "{o["id"]}" has "code", which says how its "text" is drawn; code to compare goes on a card of kind "text"')
                continue
            if o.get('text') is not None:
                p.error(f'{where}: option "{o["id"]}" has "text"; words to compare go on a card of kind "text"')
                continue
            m = media_for(d, o, kind, where, cfg, p, check_media)
            if m:
                opts.append({'id': o['id'], 'label': str(o.get('label') or ''), **m, **means_of(o, where, p),
                             **alt_of(o, where, p, name=f' of "{o["id"]}"')})
        mark_changes(opts)
        if check_media:
            ask_alt(where, [f'"{o["id"]}"' for o in opts if o['type'] != 'text' and not o.get('alt')], p)
        sheet = os.path.join(d, 'out', 'sheets', cid + '.png')
        if check_media and os.path.isfile(sheet):     # a film made again after its sheet: the sheet shows the old one
            newer = [o['src'] for o in opts if o.get('type') == 'video' and os.path.getmtime(inside(d, o['src'])) > os.path.getmtime(sheet)]
            if newer:
                p.warn(f'{where}: out/sheets/{cid}.png is older than {", ".join(newer)}, so it shows the film before it changed; '
                       f'make it again with supersteward.py sheets {os.path.basename(d)} --card {cid} before a fresh look')
        choices, choice_ids = [], set()
        for ch in c.get('choices') or []:
            if not isinstance(ch, dict) or not ID.match(str(ch.get('id') or '')) or not str(ch.get('label') or '').strip():
                p.error(f'{where}: every choice needs an "id" and a "label"')
                continue
            if ch['id'] in choice_ids:
                p.error(f'{where}: choice id "{ch["id"]}" is used twice')
                continue
            choice_ids.add(ch['id'])
            choices.append({'id': ch['id'], 'label': str(ch['label']), **means_of(ch, where, p)})
        approval = mode == 'verdict'
        if approval:
            # Approve or Needs changes: the page gives both, and nothing is suggested, so the work is looked at before
            # it is approved (approval fatigue: references/cards.md).
            if c.get('choices'):
                p.error(f'{where}: a verdict card gives its own two choices, Approve and Needs changes; remove "choices"')
            if c.get('pick', c.get('mine')):
                p.error(f'{where}: a verdict card carries no pick of yours; say what was done and checked in "line" and "evidence"')
            mode, choices, choice_ids = 'one', [dict(x) for x in VERDICT_CHOICES], {x['id'] for x in VERDICT_CHOICES}
        if mode == 'none' and choices:
            p.error(f'{where}: mode "none" has nothing to pick; remove its choices or use mode "one"')
        if mode != 'none' and not choices and not options:
            p.error(f'{where}: there is nothing to pick; add choices, or use mode "none" for a card that only takes a note')
        if any(o.get('means') for o in opts) and (mode == 'none' or choices):
            p.error(f'{where}: "means" says what picking something leads to: put it on what is picked here (' + ('nothing is' if mode == 'none' else 'the choices') + ')')
        pick = None if approval else c.get('pick', c.get('mine'))
        why = str(c.get('why', c.get('mineWhy')) or '').strip()
        if pick:
            ids = choice_ids if choices else opt_ids
            if mode == 'none':
                p.error(f'{where}: a card with mode "none" cannot carry your pick')
            elif pick not in ids:
                p.error(f'{where}: your pick "{pick}" is not one of its {"choices" if choices else "options"}')
            if not why:
                p.error(f'{where}: your pick needs a "why" (one plain sentence)')
        # Why a card to pick from has no suggestion of Claude's (lint_round asks for one or the other).
        no_pick = c.get('noPick')
        if no_pick is not None and (not isinstance(no_pick, str) or not no_pick.strip() or '\n' in no_pick or len(no_pick.strip()) > REPLY_MAX):
            p.error(f'{where}: "noPick" is one plain line, at most {REPLY_MAX} characters: why you suggest nothing here')
            no_pick = None
        elif no_pick is not None and (pick or approval or mode == 'none'):
            p.error(f'{where}: "noPick" is only for a card to pick from that carries no pick of yours')
            no_pick = None
        # How easily the decision can be changed later, and what Claude's pick rests on: one plain grey line under the
        # pick. Never a score or a percentage.
        reversible = c.get('reversible')
        if reversible is not None and reversible not in REVERSIBLE:
            p.error(f'{where}: "reversible" is "easy" (easy to change later) or "hard" (hard to undo)')
            reversible = None
        evidence = parse_evidence(c.get('evidence'), where, p)
        # What Claude does once the card is answered (approved, on a verdict card): shown before the reviewer answers,
        # and apart from the answer once it went, as Recorded, not run until Claude records the run (cmd_ran).
        action = c.get('action')
        if action is not None:
            if not isinstance(action, str) or not action.strip() or '\n' in action or len(action.strip()) > EVIDENCE_MAX:
                p.error(f'{where}: "action" is one short plain line, at most {EVIDENCE_MAX} characters: what you do once it is '
                        'answered, like "Deploy to the test server"')
                action = None
            elif mode == 'none':
                p.error(f'{where}: "action" is for a card with something to answer; a card with mode "none" only takes a note')
                action = None
            else:
                action = action.strip()
        # A round of Work the question is about: the card links to it, and that round links back (build checks it is there).
        about = c.get('aboutRound')
        if about is not None and (not isinstance(about, str) or not about.strip()):
            p.error(f'{where}: "aboutRound" is the id of a round in costs.json, like "r3"')
            about = None
        unsure = unsure_of(c, opts, where, p)
        code = [x for x in (parse_code(e, where, p) for e in (c.get('code') or [])) if x] if isinstance(c.get('code') or [], list) else []
        if c.get('code') is not None and not isinstance(c.get('code'), list):
            p.error(f'{where}: "code" is a list, like ["src/list.js:42", {{"path": "src/Card.swift", "line": 12, "label": "The card"}}]')
        card = {'key': f'{rid}--{cid}', 'id': cid, 'kind': kind, 'mode': mode, 'title': str(c.get('title') or ''),
                'line': str(c.get('line') or ''), 'from': str(c.get('from') or ''),
                'live': str(c.get('live') or ''), 'options': opts, 'choices': choices,
                'pick': pick or None, 'why': why, 'code': code, 'work': str(c.get('work') or '') or None,
                'ref': str(c.get('ref') or c.get('branch') or '') or None,
                **({'reversible': reversible} if reversible else {}), **({'evidence': evidence} if evidence else {}),
                **({'approval': True} if approval else {}), **({'action': action} if action else {}),
                **({'unsure': unsure} if unsure else {}), **({'aboutRound': about.strip()} if about else {}),
                **({'noPick': no_pick.strip()} if no_pick else {})}      # no part of the sig: it changes nothing asked
        card['sig'] = card_sig(card)
        cards.append(card)
    if not cards and not p.errors:
        p.warn('round.json has no cards yet; the page says there are no decisions in this round')
    if len(cards) > 20:
        p.warn(f'{len(cards)} cards is a long round; the decisions that matter get lost. Keep a round to the cards that need the reviewer')
    return {'id': rid, 'title': str(title), 'subtitle': str(r.get('subtitle') or cfg['subtitle'] or ''),
            'update': parse_update(r.get('update'), p, sum(1 for c in cards if c['mode'] != 'none')), 'cards': cards}


REPLY_MAX = 400                    # characters in Claude's reply to one card, and in why a card has no suggestion
UPDATE = (('done', 'Done'), ('needs', 'Needs you'), ('next', 'Next'))   # the round's update, in the order the header says it
UPDATE_MAX = 200                   # characters in one of its sentences
UPDATE_PHONE = 360                 # the narrowest common phone: each sentence and its word on one line of it
# How wide the page's system font draws each letter from space to ~, in thousandths of its size (measured in Chromium
# on a Mac, whose system font is about as wide as a phone's); others count as a wide letter, beyond Latin as a square.
EM = dict(zip(map(chr, range(32, 127)), (int(n) / 1000 for n in (
    '266 295 462 614 614 910 696 281 366 366 456 614 281 456 281 289 614 448 588 611 628 603 621 572 623 621 281 281 614 '
    '614 614 497 902 658 642 700 711 580 557 731 727 252 523 643 552 858 727 756 620 756 638 622 618 722 658 952 663 640 '
    '646 366 289 366 614 531 484 536 599 544 599 556 346 594 573 231 231 527 237 855 568 575 595 594 375 499 348 568 526 '
    '759 509 527 523 366 243 366 614').split())), **{'\u2018': .281, '\u2019': .281, '\u201c': .443, '\u201d': .443,
                                                    '\u2013': .568, '\u2014': .869, '\u2026': .789})


def update_line_px(word, sentence):
    """About how wide a sentence of the update draws on a phone after its word (in the ink, at 600), in CSS pixels at
    15 px, with 3% to spare for another phone's font."""
    em = lambda t: sum(EM.get(c, .76 if ord(c) < 0x300 else 1.0) for c in t)
    return 15 * (em(word + ' ') * 1.06 + em(sentence)) * 1.03


def asks_words(n):
    """How many answers the round asks for, as the header says it before Claude's words: '5 answers.', or nothing."""
    return f'{n} answer{"" if n == 1 else "s"}.' if n else ''


def parse_update(u, p, asks=0):
    """The round's update, at the top of the page in the subtitle's place: three plain sentences, what was done, what
    needs the reviewer and what's next ({"done", "needs", "next"}). Gives them stripped, or None when there is none."""
    if u is None:
        return None
    how = ('"update" is three plain sentences, one line each and at most %d characters: {"done": "What this round did", '
           '"needs": "What needs the reviewer", "next": "What comes after"}' % UPDATE_MAX)
    keys = [k for k, _ in UPDATE]
    if not isinstance(u, dict) or set(u) != set(keys):
        p.error(f'round.json: {how}' + (f'; it has {", ".join(sorted(map(str, u)))}' if isinstance(u, dict) else ''))
        return None
    out = {}
    for k in keys:
        t = u[k].strip() if isinstance(u[k], str) else ''
        if not t or '\n' in t or len(t) > UPDATE_MAX:
            p.error(f'round.json: "update" "{k}" ' + ('is too long' if len(t) > UPDATE_MAX else 'is empty or not one line') + f'; {how}')
            return None
        out[k] = t
    # The update's three lines stand where the subtitle's one did: two lines lower for the first decision on a phone.
    # A sentence that wraps costs a line more each time; it still builds, with a warning.
    room = UPDATE_PHONE - 32 - 28  # the page's 16 px gutters on a phone, the icon's column and the word's space
    for k, word in UPDATE:
        lead = asks_words(asks) if k == 'needs' else ''
        wide = update_line_px(word, f'{lead} {out[k]}' if lead else out[k])
        if wide > room:
            p.warn(f'round.json: "update" "{k}" is wider than one line of a {UPDATE_PHONE} px phone with "{word}{lead and " " + lead}" before it '
                   f'(about {round(wide / room * 100)}% of the line): it wraps, and pushes the first decision down a line; say it shorter')
    return out


def update_html(u, asks=0):
    """The update for the header: each sentence after its word, as one short list (a screen reader hears it as one). Each
    line has an icon the page already uses for the same thing (done, needs you, next), only for the eye: the word says it."""
    glyph = lambda state, shape: f'<svg class="g" data-s="{state}" aria-hidden="true"><use href="#g-{shape}"/></svg>'
    # Needs you gives the number of answers the round asks for, the same as Review's, before Claude's words; the page
    # keeps it true as they are given (page.js: drawNeeds).
    words = lambda k: esc(u[k]) if k != 'needs' else f'<span><span class="u-n">{asks_words(asks)}</span> <span class="u-w">{esc(u[k])}</span></span>'
    # Needs you with nothing in it ("Nothing on this page.") calls for no one: a plain check, never the amber mark.
    calm = re.match(r'(?:nothing|none)\b', u['needs'], re.I)
    marks = {'done': glyph('done', 'done'), 'needs': icon('check') if calm else glyph('waiting', 'needs'), 'next': icon('next')}
    return ('<ul class="update" aria-label="This round">'
            + ''.join(f'<li data-u="{k}">{marks[k]}<span class="u"><b>{word}</b> {words(k)}</span></li>' for k, word in UPDATE) + '</ul>')


def parse_evidence(ev, where, p):
    """What a pick or a piece of work rests on: one short plain phrase (as before 0.6), or {"state", "how"}. The state is
    verified (seen: run, measured or filmed), inferred (reasoned from code, docs or data, not run) or unverified; a
    verified state needs its how. Never a score or a percentage. Gives the phrase, the object as {state, how}, or None."""
    if ev is None:
        return None
    score = lambda t: EVIDENCE_SCORE.search(unicodedata.normalize('NFKC', t))
    if isinstance(ev, str):
        text = ev.strip()
        if not text or '\n' in text or len(text) > EVIDENCE_MAX:
            p.error(f'{where}: "evidence" is one short plain phrase (at most {EVIDENCE_MAX} characters), like "Not tested yet", '
                    'or {"state": "verified", "how": "Filmed on a phone build"}')
            return None
        if score(text):
            p.error(f'{where}: "evidence" says what the pick rests on in words, never a score or a percentage')
            return None
        if bare_verified(text):
            p.error(f'{where}: "evidence" says only "{text}"; Verified always says how. Use {{"state": "verified", "how": '
                    '"<what you ran, measured or filmed>"}')
            return None
        return text
    if not isinstance(ev, dict):
        p.error(f'{where}: "evidence" is {{"state": "verified" | "inferred" | "unverified", "how": "<a few words>"}}')
        return None
    extra = sorted(set(ev) - {'state', 'how', 'where'})
    if extra:
        p.error(f'{where}: "evidence" has only "state", "how" and "where", not {", ".join(extra)}')
        return None
    state, how = ev.get('state'), ev.get('how', '')
    if state not in EVIDENCE_STATES:
        p.error(f'{where}: evidence "state" is verified (you ran, measured or filmed it), inferred (reasoned from code, docs '
                'or data, not run) or unverified')
        return None
    if how is None:
        how = ''
    if not isinstance(how, str) or '\n' in how or len(how.strip()) > EVIDENCE_MAX:
        p.error(f'{where}: evidence "how" is one short plain phrase, at most {EVIDENCE_MAX} characters')
        return None
    how = how.strip()
    if state == 'verified' and (not how or bare_verified(how)):
        p.error(f'{where}: verified evidence needs its "how": what you ran, measured or filmed, in a few words')
        return None
    if how and score(how):
        p.error(f'{where}: evidence "how" says what you did in words, never a score or a percentage')
        return None
    place = ev.get('where')
    if place is None:
        return {'state': state, 'how': how}
    if state != 'verified' or not isinstance(place, str) or not place.strip() or '\n' in place or len(place.strip()) > WHERE_MAX or score(place):
        p.error(f'{where}: evidence "where" is for verified, when it wasn\'t everywhere: one plain line of at most {WHERE_MAX} '
                'characters, like "in Chrome only"')
        return None
    return {'state': state, 'how': how, 'where': place.strip()}


def plain(t):
    """Text as a signature compares it: every character kept (Markdown marks too: in "Remove *.log?" the * is the
    decision), one letter however it is composed (Unicode NFC), and spaces and line breaks collapsed."""
    return ' '.join(unicodedata.normalize('NFC', str(t or '')).split())


def card_sig(c):
    """The decision a card asks, as a short fingerprint: the question (title and line, by their words), how many answers
    it takes, each option by id with its label, its kind and its content (a picture or film by its content's hash, so a
    renamed file is the same and a new film under the old name is not; a wording by its words; code with every space and line
    break, which can change what it does), each choice, Claude's
    pick, what the pick rests on, how easy it is to undo, what Claude does once it is answered, what each option leads to
    and the words Claude is unsure of (these three only when the card says: a card without them keeps the signature it had). Not the why, code links, the from line or the live line, and
    not the order of options: new words there are no new decision. An answer keeps the fingerprint it was given against,
    so the page can say when the card changed after it."""
    ev = c.get('evidence')
    body = [plain(c['title']), plain(c['line']), c['mode'],
            sorted([o['id'], plain(o['label']), o['type'], o.get('hash') or (o.get('src') or '' if o['type'] != 'text' else
                    ['code', unicodedata.normalize('NFC', o['text'])] if o.get('code') else plain(o.get('text')))]
                   for o in c['options']),
            sorted([x['id'], plain(x['label'])] for x in c['choices']), c['pick'],
            [ev['state'], plain(ev.get('how'))] if isinstance(ev, dict) else plain(ev), c.get('reversible') or '']
    if c.get('action'):
        body.append(plain(c['action']))
    leads = sorted([x['id'], plain(x['means'])] for x in c['options'] + c['choices'] if x.get('means'))
    if leads:
        body.append({'means': leads})
    if c.get('unsure'):
        body.append({'unsure': sorted([plain(u['words']), plain(u['why'])] for u in c['unsure'])})
    return hashlib.sha1(json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()[:12]


def snapshot_sig(shot):
    """The signature of a card from an answer's copy of it (read_card): the copy holds all the signature is made of, so a
    copy that was changed since no longer gives the signature the answer carries."""
    try:
        return card_sig({**shot, 'pick': shot['pick'] or None, 'options': [{'type': '', **o} for o in shot['options']]})
    except (KeyError, TypeError, UnicodeEncodeError):
        return None


def card_snapshot(c):
    """A built card as the reviewer's page shows it (references/answers.md, the card snapshot): its signature, question,
    mode, Claude's pick, the id of the piece of work it belongs to, each option (a wording with its full text, and whether it
    is code, a picture
    or film by its file and content hash) and each choice, with what it leads to when it says, what the pick rests on,
    how easy it is to undo, what Claude does once it is answered and the words it is unsure of (when it says). Every answer
    the page sends carries this copy, and
    published.json keeps it for each signature published, so an answer keeps its meaning when Claude later relabels or
    removes an option. page.js builds the identical object from the same built card."""
    to = lambda o: {'means': o['means']} if o.get('means') else {}

    def opt(o):
        if o.get('type') == 'text':
            return {'id': o['id'], 'label': o.get('label') or '', 'type': 'text', 'text': o.get('text') or '', **({'code': True} if o.get('code') else {}), **to(o)}
        return {'id': o['id'], 'label': o.get('label') or '', 'type': o.get('type'), 'src': o.get('src') or '', 'hash': o.get('hash') or '', **to(o)}
    return {'sig': c['sig'], 'title': c['title'], 'line': c.get('line') or '', 'mode': c['mode'], 'pick': c.get('pick') or '',
            'work': c.get('work') or '',
            'options': [opt(o) for o in c['options']], 'choices': [{'id': x['id'], 'label': x.get('label') or '', **to(x)} for x in c['choices']],
            'evidence': c.get('evidence') if c.get('evidence') is not None else None, 'reversible': c.get('reversible') or '',
            **({'action': c['action']} if c.get('action') else {}),
            **({'unsure': [{'words': u['words'], 'why': u['why']} for u in c['unsure']]} if c.get('unsure') else {})}


def check_checks(ck, where, p):
    """A piece of work's checks: how many ran and passed, from a real run, and in plain words what ran, where, at which
    revision and when, what it didn't cover, why a check failed, and a link to the evidence."""
    if ck is None:
        return
    if not isinstance(ck, dict):
        p.error(f'{where}: "checks" is {{"run": 64, "passed": 64, "what": "...", "where": "..."}}')
        return
    run, passed = ck.get('run'), ck.get('passed')
    if not (isinstance(run, int) and isinstance(passed, int) and not isinstance(run, bool) and 0 <= passed <= run):
        p.error(f'{where}: checks need "run" and "passed" as whole numbers, with passed no more than run')
    elif not (ck.get('what') and ck.get('where')):
        p.warn(f'{where}: checks say how many ran but not what ran and where; add "what" and "where" so the count means something')
    if ck.get('why') is not None and isinstance(run, int) and isinstance(passed, int) and passed >= run:
        p.error(f'{where}: checks "why" says why a check failed, and nothing failed: leave it out')
    for k, most in CHECKS_TEXT.items():
        v = ck.get(k)
        if v is not None and (not isinstance(v, str) or not v.strip() or '\n' in v or len(v) > most):
            p.error(f'{where}: checks "{k}" is one plain line of at most {most} characters')
    if ck.get('at') is not None and not parse_time(ck.get('at')):
        p.error(f'{where}: checks "at" is an ISO time, like 2026-12-04T07:40+00:00')
    if ck.get('url') is not None and not (isinstance(ck.get('url'), str) and ck['url'].startswith('https://')):
        p.error(f'{where}: checks "url" is an https:// address')


def how_it_ended(h):
    """What an ended step says of its end, as the field that is wrong, or None when all is right: "ok" (true or false), and
    with it "ran" (one plain line) and "out" (the lines that matter of what came back, plain text)."""
    if 'ok' in h and not isinstance(h['ok'], bool) or 'ok' not in h and ('ran' in h or 'out' in h):
        return 'ok'
    ran, out, odd = h.get('ran', 'x'), h.get('out', 'x'), r'[\x00-\x08\x0b-\x1f\x7f]'
    if not isinstance(ran, str) or not ran.strip() or '\n' in ran or len(ran) > STEP_MAX or re.search(odd, ran):
        return 'ran'
    if not isinstance(out, str) or not out.strip() or len(out) > OUT_MAX or len(out.split('\n')) > OUT_LINES or re.search(odd, out):
        return 'out'
    return None


def past_step(h):
    """One ended step of a piece's history, held to the rules of the step under way."""
    return (isinstance(h, dict) and not how_it_ended(h) and h.get('phase') in WORK_PHASES and isinstance(h.get('step'), str) and bool(h['step'].strip())
            and '\n' not in h['step'] and len(h['step']) <= STEP_MAX and (h.get('at') is None or bool(parse_time(h['at'])))
            and (h.get('for') is None or figure(h['for']) is not None))


def step_clock():
    """Now, to the second: a step can take less than the minute other times are kept to."""
    return dt.datetime.now().astimezone().isoformat(timespec='seconds')


def ended_step(phase, step, began):
    """A step that just ended, for the history: when it began and how many minutes it took, each only where the record
    kept a start that can be true."""
    h, t = {'phase': phase, 'step': step}, parse_time(began) if began else None
    took = (parse_time(step_clock()) - t).total_seconds() / 60 if t else -1
    if took >= 0:
        h['at'] = began
        if round(took, 2) > 0:
            h['for'] = round(took, 2)
    return h


def check_now(x, where, p):
    """What a piece is doing now (a phase from WORK_PHASES, the step it is on, since when) and its progress: real counts
    of something named, never more done and failed than there are."""
    if x.get('phase') is not None and x.get('phase') not in WORK_PHASES:
        p.error(f'{where}: "phase" is one of {", ".join(WORK_PHASES)}')
    st = x.get('step')
    if st is not None and (not isinstance(st, str) or not st.strip() or '\n' in st or len(st) > STEP_MAX):
        p.error(f'{where}: "step" is one plain line of at most {STEP_MAX} characters')
    for k in ('since', 'waitingSince'):
        if x.get(k) is not None and not parse_time(x.get(k)):
            p.error(f'{where}: "{k}" is an ISO time, like 2026-12-04T07:40+00:00')
    hist = x.get('steps')
    if hist is not None and not (isinstance(hist, list) and len(hist) <= STEPS_MAX and all(past_step(h) for h in hist)):
        p.error(f'{where}: "steps" is at most {STEPS_MAX} ended steps, each {{"phase": "editing", "step": "..."}} with "at" '
                '(an ISO time) and "for" (minutes) when known, and "ok" (true or false) when it is known how it ended, with "ran" '
                f'(one plain line) and "out" (at most {OUT_LINES} lines and {OUT_MAX} characters)')
    pr = x.get('progress')
    if pr is None:
        return
    whole = lambda v: isinstance(v, int) and not isinstance(v, bool)
    if not (isinstance(pr, dict) and whole(pr.get('done')) and whole(pr.get('total')) and pr['total'] > 0 and pr['done'] >= 0
            and (pr.get('failed') is None or (whole(pr['failed']) and pr['failed'] >= 0)) and pr['done'] + (pr.get('failed') or 0) <= pr['total']):
        p.error(f'{where}: "progress" is {{"done": 3, "total": 5, "of": "films"}} in whole numbers (with "failed" if any did), '
                'done and failed no more than the total')
    elif not (isinstance(pr.get('of'), str) and pr['of'].strip() and '\n' not in pr['of'] and len(pr['of']) <= PROGRESS_OF_MAX):
        p.error(f'{where}: "progress" says what it counts in "of", a few words ("films", "steps"), at most {PROGRESS_OF_MAX} characters')


def load_costs(d, p):
    path = os.path.join(d, 'costs.json')
    if not os.path.exists(path):
        return {'rounds': []}
    data = read_json(path, 'costs.json')
    if not isinstance(data, dict) or not isinstance(data.get('rounds', []), list):
        p.error('costs.json needs "rounds": a list (supersteward.py cost start makes one)')
        return {'rounds': []}
    for r in data.get('rounds') or []:
        if isinstance(r, dict):
            name = f'costs.json: {r.get("title") or r.get("round")}'
            unfigured(name, r, ('usd',), p, fig_dec)
            if isinstance(r.get('weeklyUsage'), dict):
                unfigured(name + ', weeklyUsage', r['weeklyUsage'], ('atStart', 'atAnswer', 'atEnd'), p, share)
            for a in r.get('agents') or []:
                if isinstance(a, dict):
                    unfigured(f'{name}, agent "{a.get("name") or a.get("id")}"', a, ('tokens', 'minutes'), p)
    if isinstance(data.get('weekly'), dict):
        unfigured('costs.json: weekly', data['weekly'], ('percent',), p, share)
    return data


# ---------------------------------------------------------------- page parts

def fmt_minutes(m):
    """A duration as the page prints it: 45m, 2h 15m, 1d 3h (two units at most)."""
    m = int(round(m))
    if m < 60:
        return f'{m}m'
    d, m = divmod(m, 1440)
    h, m = divmod(m, 60)
    if d:
        return f'{d}d {h}h' if h else f'{d}d'
    return f'{h}h {m}m' if m else f'{h}h'


def fmt_tokens(n):
    """Tokens as the page prints them: 950, 182k, 1.2M."""
    if n >= 999500:
        return f'{n / 1e6:.1f}'.rstrip('0').rstrip('.') + 'M'
    if n >= 1e3:
        return f'{n / 1e3:.0f}k'
    return str(int(n))


def figure(v):
    """A figure read off the host (tokens, minutes, a share of the weekly limit): a finite number of 0 or more, else None.
    Not a number, infinity or below 0 can't be true: it is not recorded, never 0."""
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0 else None


def share(v):
    """A share in percent (how full an agent's memory is, how much of the weekly limit is used): a figure of at most 100,
    else None. More can't be true."""
    return v if figure(v) is not None and v <= 100 else None


def planned(v):
    """How long a piece of work is expected to take, in minutes: more than 0, else None. A plan of no time is no plan."""
    return v if figure(v) else None


# Work's figures, and which of them is a share or a plan.
WORK_FIGURES = {'tokens': figure, 'minutes': figure, 'context': share, 'expect': planned}


def figure_arg(kind, ok=figure):
    """The type of a figure's option: what figure() or share() would leave out is refused, so it is never logged."""
    def parse(text):
        try:
            v = kind(text)
        except ValueError:
            v = None
        if ok(v) is None:
            most = ', and at most 100' if ok is share else ''
            raise argparse.ArgumentTypeError(f'"{text}" is not a plan: give the minutes it should take, more than 0, or leave it out' if ok is planned else
                                             f'"{text}" is not a figure: give a number of 0 or more{most}, or leave it out when you couldn\'t read it')
        return v
    return parse


def unfigured(where, holder, keys, p, ok=figure):
    """Warns, by name, about each figure in a file (edited by hand, or written before figures were checked) that can't be
    true: it is left out, as not recorded."""
    for k in keys:
        v = holder.get(k)
        if v is not None and ok(v) is None:
            p.warn(f'{where}: {k} is {v!r}, which can\'t be a figure (not a number, infinite, below 0{", or above 100%" if ok is share else ", or 0" if ok is planned else ""}): left out as not recorded')


def not_finite(v, where):
    """Where a value holds NaN or infinity: JSON has neither, and one anywhere in the page's data stops the page reading
    any of it."""
    if isinstance(v, float) and not math.isfinite(v):
        yield where
    elif isinstance(v, dict):
        for k, x in v.items():
            yield from not_finite(x, f'{where}.{k}')
    elif isinstance(v, list):
        for i, x in enumerate(v):
            yield from not_finite(x, f'{where}[{i}]')


def refuse_not_finite(v, where, p):
    for at in not_finite(v, where):
        p.error(f"{at} is not a number (NaN or infinity), which the page can't read: fix it in the file it comes from")


def money_or_none(raw):
    """A dollar figure in costs.json as an exact Decimal, or None where it can't be one."""
    if not isinstance(raw, (int, float, Decimal)) or isinstance(raw, bool):
        return None
    try:
        return money_dec(raw)
    except ValueError:
        return None


def price_of(a):
    """An agent's list price, or None where it has none."""
    return money_or_none(a['price'].get('usd')) if isinstance(a.get('price'), dict) else None


# Where a call's tokens go, and its price: the four parts add up to the whole. Thinking is inside the output, never a fifth.
PARTS = ('input', 'write', 'read', 'output')
WHO_MAX, WHO_OLD = 40, 8     # agents listed for the newest round, and for each older one; the rest are counted (the live record has room for so much)


def share_cents(values, total):
    """Exact amounts rounded to the cent so that they add up to total, itself in cents: each is rounded down, and the cents
    left over go to those that lost the most."""
    out = {k: v.quantize(Decimal('0.01'), rounding=ROUND_DOWN) for k, v in values.items()}
    left = int((total - sum(out.values(), Decimal(0))) * 100)
    for k in sorted(values, key=lambda k: out[k] - values[k])[:max(left, 0)]:
        out[k] += Decimal('0.01')
    return out


def is_main(a):
    return str(a.get('id') or '').startswith('session-') or str(a.get('name') or '').strip().lower() == 'main session'


def agent_labels(r):
    """Each agent of a round with the neutral label the page gives it: the main session, and its helpers numbered in the
    order they were logged, so a number stays with its helper from one sync to the next."""
    seen = {'main': 0, 'helper': 0}
    for a in r.get('agents') or []:
        if isinstance(a, dict):
            kind = 'main' if is_main(a) else 'helper'
            seen[kind] += 1
            yield a, kind, seen[kind]


def agent_usage(a):
    """An agent's calls and tokens by part, where its transcript was read, else None. A figure that can't be true is none."""
    u = a.get('usage')
    if not isinstance(u, dict) or not all(isint(u.get(k)) and u[k] >= 0 for k in ('calls', 'input', 'write5m', 'write1h', 'read', 'output')):
        return None
    return {'calls': u['calls'], 'input': u['input'], 'write': u['write5m'] + u['write1h'], 'read': u['read'], 'output': u['output']}


def agent_price_parts(a):
    """An agent's list price by part, or None where it was logged before the parts were kept, or they don't add up to it."""
    raw = a['price'].get('parts') if isinstance(a.get('price'), dict) else None
    if price_of(a) is None or not isinstance(raw, dict):
        return None
    out = {k: money_or_none(raw.get(k)) for k in PARTS}
    if None in out.values() or abs(sum(out.values()) - price_of(a)) > Decimal('0.001'):
        return None
    t = money_or_none(raw.get('thinking'))
    return {**out, 'thinking': t if t is not None and t <= out['output'] + Decimal('0.000001') else None}


def round_spent(r, most=None):
    """Where a round's tokens and list price went, by part, and what each agent took. The parts and the agents both add up
    to the list price shown, to the cent; a price with no parts (from an older version) is the rest, never spread over
    them. An agent is a label, never its name: that is the description Claude gave it, words from the conversation.
    Anything not read is None or counted as unread, never 0."""
    rows = [(a, kind, n, agent_usage(a), price_of(a), agent_price_parts(a)) for a, kind, n in agent_labels(r)]
    if not rows:
        return None
    read = [u for _, _, _, u, _, _ in rows if u]
    split = [x for *_, x in rows if x]
    priced = {i: x[4] for i, x in enumerate(rows) if x[4] is not None}
    total = cents(sum(priced.values(), Decimal(0)))
    by = {k: sum((x[k] for x in split), Decimal(0)) for k in PARTS}
    shown = share_cents({**by, 'rest': sum((x[4] for x in rows if x[4] is not None and not x[5]), Decimal(0))}, total)
    each = share_cents(priced, total)
    thought = [x['thinking'] for x in split if x['thinking'] is not None]
    who = []
    for i, (a, kind, n, u, usd, parts) in enumerate(rows):
        models = list(dict.fromkeys(model_name(m) for m in (a['models'] if isinstance(a.get('models'), dict) else [a.get('model')]) if m))
        told = a.get('efforts') if isinstance(a.get('efforts'), dict) else None
        efforts = [e for e in told if e in EFFORTS] if told is not None else [a['effort']] if a.get('effort') in EFFORTS else []
        think = a['usage'].get('thinking') if u else None
        who.append({'kind': kind, 'n': n, 'models': models, 'efforts': efforts,
                    'effortUnknown': a['effortUnknown'] if isint(a.get('effortUnknown')) and a['effortUnknown'] > 0 else 0,
                    'calls': u['calls'] if u else None, 'input': u['input'] + u['write'] + u['read'] if u else None, 'output': u['output'] if u else None,
                    'thinking': think if u and isint(think) and 0 <= think <= u['output'] else None,
                    'usd': money_json(each[i]) if i in each else None, 'parts': {k: round(float(parts[k]), 4) for k in PARTS} if parts else None,
                    'minutes': round(a['minutes'], 1) if figure(a.get('minutes')) is not None else None,
                    'session': kind == 'main' and a.get('source') == 'transcript'})
    # The main session first, then its helpers by what they cost, those with no price last.
    who.sort(key=lambda w: (w['kind'] != 'main', w['usd'] is None, -(w['usd'] or 0), w['n']))
    return {'agents': len(rows), 'calls': sum(u['calls'] for u in read) if read else None,
            'tokens': {k: sum(u[k] for u in read) for k in PARTS} if read else None, 'unread': len(rows) - len(read),
            'usd': {k: money_json(shown[k]) for k in PARTS} if split else None, 'rest': money_json(shown['rest']), 'unpriced': len(rows) - len(priced),
            'thinkingUsd': money_json(min(cents(sum(thought, Decimal(0))), shown['output'])) if thought else None,
            'who': who[:most or WHO_MAX], 'more': max(len(who) - (most or WHO_MAX), 0)}


def task_roots(items):
    """Each piece of work's id and the piece it counts with: a helper's own piece counts with the one it helps."""
    ids = {x['id']: x for x in items if isinstance(x, dict) and x.get('id')}
    return {i: x['parent'] if isinstance(x.get('parent'), str) and x['parent'] in ids else i for i, x in ids.items()}


def task_times(items, costs, r):
    """When each piece of work was being worked on, as (piece, from, to, whether round r can take it): each stretch the
    record kept (`worked`, and the one under way since `resumed`); where it kept none, from its start to its finish, to its
    last update while it waits or is stuck, or still going (None). One with no start, finished with no finish, or with
    times out of order has none. A piece that names a later round takes nothing from this one, but its time still counts
    as time with another task open."""
    order = [x.get('round') for x in costs.get('rounds') or [] if isinstance(x, dict)]
    roots, by, out = task_roots(items), {x['id']: x for x in items if isinstance(x, dict) and x.get('id')}, []
    at = order.index(r.get('round')) if r.get('round') in order else len(order)
    for i, x in by.items():
        if x.get('status') == 'queued':
            continue
        rid, active = x.get('round') or by[roots[i]].get('round'), x.get('status') in NOW_STATUS
        kept = [w for w in x['worked'] if isinstance(w, list) and len(w) == 2] if isinstance(x.get('worked'), list) else None
        end = x.get('ended') if x.get('status') in ('done', 'dropped') else x.get('updated')
        spans = [(a, z, True) for a, z in kept or ()] + ([(x.get('resumed') or x.get('started'), None, False)] if active else [(x.get('started'), end, True)] if kept is None else [])
        for a, z, shut in spans:
            a, z = parse_time(a), parse_time(z)
            if a and not (shut and (not z or z <= a)):
                out.append((roots[i], a, z, not rid or (rid in order and order.index(rid) <= at)))
    return out


def stretches(x, key, since):
    """The stretches a piece's record kept under a key, and the one under way since the time given (its end None)."""
    kept = [(parse_time(w[0]), parse_time(w[1])) for w in x[key] if isinstance(w, list) and len(w) == 2] if isinstance(x.get(key), list) else []
    t = parse_time(since) if x.get('status') in NOW_STATUS else None
    return [(a, z) for a, z in kept if a and z and z > a] + ([(t, None)] if t else [])


def round_spans(r, items, current, now):
    """What a round's time is told from, for round_time and round_lanes alike, in whole minutes of the clock: its start,
    where its own time ends, its answers (None before them), and each piece with its stretches worked on and being checked,
    cut to that time, and whether any of them began before it (early) or went on past the publishing (past). None where the
    record can't say (round_time)."""
    start, published, answered = (parse_time(r.get(k)) for k in ('started', 'published', 'answered'))
    end = published or (now if current and not answered else None)
    if not start or not end or r.get('startedFrom') == 'answers' or not (answered or current):
        return None
    minute = lambda t: int(t.timestamp() // 60)
    a, z, over = minute(start), minute(end), minute(answered) if answered else None
    if z < a or (over is not None and over < z):
        return None
    clip = lambda spans: [(max(minute(s), a), min(minute(e) if e else z, z)) for s, e in spans]
    early = lambda spans: any(minute(s) < a and (e is None or minute(e) > a) for s, e in spans)
    past = lambda spans: bool(published) and any((e is None or minute(e) > z) and (over is None or minute(s) < over) for s, e in spans)
    pieces = [(x, stretches(x, 'worked', x.get('resumed') or (None if isinstance(x.get('worked'), list) else x.get('started'))),
               stretches(x, 'checking', x.get('checkingSince'))) for x in items if isinstance(x, dict)]
    return a, z, over, [(x, clip(w), clip(c), early(w + c), past(w + c)) for x, w, c in pieces]


def within(spans, t):
    return any(s <= t < e for s, e in spans)


def round_time(r, items, current, now):
    """Where a round's time went, from its start to the answers, in whole minutes that add up to that span: working,
    checking (only checks were going on), waiting (on the reviewer: published to answered) and none (no record covers it).
    Every piece worked on in that time counts, whichever round it names, and the clock counts once: a minute with one piece
    worked on and another checked is working. Once the page is published, it waits on the reviewer, whatever else goes on.
    With no answers yet, the round under way is told up to then (waiting None: the page counts it on), or, not published,
    up to now. None where the record can't say: a likely start, a time missing or out of order, or no stretch kept in
    it. A piece finished before stretches were kept has none: it may have waited in between."""
    told = round_spans(r, items, current, now)
    if not told:
        return None
    a, z, over, pieces = told
    cuts = sorted({a, z} | {t for _, w, c, *_ in pieces for s, e in w + c if s < e for t in (s, e)})
    got = {'working': 0, 'checking': 0}
    for s, e in zip(cuts, cuts[1:]):
        if any(within(w, s) and not within(c, s) for _, w, c, *_ in pieces):
            got['working'] += e - s
        elif any(within(c, s) for _, _, c, *_ in pieces):
            got['checking'] += e - s
    if not sum(got.values()):
        return None
    return {**got, 'waiting': over - z if over is not None else None, 'none': z - a - sum(got.values())}


def round_lanes(r, items, current, now, shown=None):
    """When each task ran in a round: the strip's own stretches (round_spans), a lane a task, in minutes from the round's
    start, working where it was worked on and checking where only its checks ran. In the order they began, a helper right
    after its parent. A task the page no longer lists (not in shown) is counted (more), not drawn, and so is one open in
    that time whose own times were never kept (untold). after says that work went on once the page was published, of a lane
    and of the round: none of it is drawn, as the strip counts that time as the reviewer's. before says of a lane that its
    first stretch began earlier than the round, whose start it is cut to. None with fewer than two to draw: the strip says
    that already."""
    told = round_spans(r, items, current, now)
    if not told:
        return None
    a, z, _, pieces = told
    lanes, more, untold = {}, 0, 0
    for x, w, c, before, after in pieces:
        # Finished, or waiting, with no stretch to say when it ran: before they were kept, or logged once it was done.
        if not (w or c) and (x.get('status') == 'done' or not isinstance(x.get('worked'), list)):
            on, off = parse_time(x.get('started')), parse_time(x.get('ended')) if x.get('status') in ('done', 'dropped') else None
            untold += bool(on) and on.timestamp() // 60 < z and (off is None or off.timestamp() // 60 > a)
            continue
        cuts, ran = sorted({t for s, e in w + c if s < e for t in (s, e)}), {'working': [], 'checking': []}
        for s, e in zip(cuts, cuts[1:]):
            to = ran['checking'] if within(c, s) else ran['working'] if within(w, s) else None
            if to and to[-1][1] == s - a:
                to[-1][1] = e - a
            elif to is not None:
                to.append([s - a, e - a])
        if not any(ran.values()):
            continue
        if shown is not None and x.get('id') not in shown:
            more += 1
        else:
            lanes[x.get('id')] = (min(v[0][0] for v in ran.values() if v), x.get('parent'), {'id': x.get('id'), **{k: v for k, v in ran.items() if v}, **({'before': True} if before else {}), **({'after': True} if after else {})})
    if len(lanes) < 2:
        return None
    # A helper goes by its parent's start, then its own; one whose parent has no lane here stands by itself.
    under = lambda i: lanes[i][1] if lanes[i][1] in lanes and lanes[i][1] != i else i
    order = sorted(lanes, key=lambda i: (lanes[under(i)][0], list(lanes).index(under(i)), under(i) != i, lanes[i][0]))
    return {'list': [lanes[i][2] for i in order], 'more': more, 'untold': untold, 'after': any(p[-1] for p in pieces)}


def round_tasks(r, items, shown=None):
    """What each piece of work took of a round's tokens and list price: an agent given to a piece (cost ... --work) counts
    there whole; any other, by the calls it made while exactly one piece was being worked on (about, as times are). The
    rest is shared, never split by a guess, and it all adds up to the round's list price, to the cent. None when nothing
    is tied to a piece. Pieces the page has no room for (not in shown) are counted together (older)."""
    roots, got = task_roots(items), {}
    for a in [a for a in r.get('agents') or [] if isinstance(a, dict)]:
        whole = roots.get(a.get('work')) if isinstance(a.get('work'), str) else None
        usd, tokens = price_of(a), a.get('tokens') if figure(a.get('tokens')) is not None else None
        if whole:
            part = [(whole, usd, tokens, False)]
        else:
            part = [(roots[i], money_or_none(t.get('usd')) if usd is not None else None, t.get('tokens') if isint(t.get('tokens')) else None, True)
                    for i, t in (a['tasks'].items() if isinstance(a.get('tasks'), dict) else ()) if i in roots and isinstance(t, dict)]
            # Parts that come to more than the whole can't be true: the agent stays shared.
            if sum((u or 0 for _, u, _, _ in part), Decimal(0)) > (usd or 0) + Decimal('0.001') or sum(n or 0 for _, _, n, _ in part) > (tokens or 0):
                part = []
        for i, u, n, about in part:
            g = got.setdefault(i, {'usd': None, 'tokens': None, 'about': False})
            g['usd'] = g['usd'] if u is None else (g['usd'] or Decimal(0)) + u
            g['tokens'] = g['tokens'] if n is None else (g['tokens'] or 0) + n
            g['about'] = g['about'] or about
    if not got:
        return None
    f = round_figures(r)
    usd = {i: g['usd'] for i, g in got.items() if g['usd'] is not None}
    cent = share_cents({**usd, '': max(f['listUsd'] - sum(usd.values(), Decimal(0)), Decimal(0))}, cents(f['listUsd'])) if f['listUsd'] is not None else {}
    each = {i: {**g, 'usd': cent.get(i)} for i, g in got.items()}
    away = [g for i, g in each.items() if shown is not None and i not in shown]
    add = lambda k: sum(g[k] for g in away if g[k] is not None) if any(g[k] is not None for g in away) else None
    told = [g['tokens'] for g in got.values() if g['tokens'] is not None]
    return {'list': [{'id': i, 'usd': money_json(g['usd']) if g['usd'] is not None else None, 'tokens': g['tokens'], 'about': g['about']}
                     for i, g in each.items() if shown is None or i in shown],
            'older': {'n': len(away), 'usd': money_json(add('usd')) if add('usd') is not None else None, 'tokens': add('tokens')} if away else None,
            'shared': {'usd': money_json(cent['']) if cent else None, 'tokens': max(f['tokens'] - sum(told), 0) if f['tokens'] is not None else None}}


def round_figures(r):
    """What a costs.json round adds up to: wall times, agents, tokens, the weekly limit, money."""
    started, published, answered = (parse_time(r.get(k)) for k in ('started', 'published', 'answered'))
    agents = [a for a in r.get('agents') or [] if isinstance(a, dict)]
    # A figure nobody read is unknown, never 0: no figures at all give None, and some missing are counted beside the sum.
    # One that can't be true (figure()) is unknown too.
    known = lambda k: [a[k] for a in agents if figure(a.get(k)) is not None]
    tokens = int(sum(known('tokens'))) if known('tokens') else None
    minutes = float(sum(known('minutes'))) if known('minutes') else None
    usd = [x for x in (price_of(a) for a in agents) if x is not None]
    raw_usd = r.get('usd')
    try:
        round_usd = cents(money_dec(raw_usd)) if isinstance(raw_usd, (int, float, str)) and not isinstance(raw_usd, bool) else None
    except ValueError:
        round_usd = None
    usage = r.get('weeklyUsage') if isinstance(r.get('weeklyUsage'), dict) else {}
    u0, u1 = share(usage.get('atStart')), share(usage.get('atAnswer', usage.get('atEnd')))
    # What a span or the weekly limit's change can't be is unknown, never 0, with the reason why.
    early = started and published and published < started
    reset = u0 is not None and u1 is not None and u1 < u0
    return {'started': started, 'published': published, 'answered': answered, 'agents': len(agents), 'tokens': tokens,
            'prep': None if early or not (started and published) else published - started,
            'prepWhy': 'it shows as published before it started' if early else '',
            'points': None if reset or u0 is None or u1 is None else u1 - u0,
            'pointsWhy': 'the weekly limit reset during it' if reset else '',
            'minutes': minutes, 'u0': u0, 'u1': u1, 'usd': round_usd, 'missing': len(agents) - len(known('tokens')),
            # Figures that hold less than was used: an agent read only in part, or transcripts a folder couldn't give.
            'short': sum(1 for a in agents if a.get('short') is True) + (1 if r.get('transcriptsShort') else 0),
            'listUsd': sum(usd, Decimal(0)) if usd else None, 'listMissing': len(agents) - len(usd)}


def iso(t):
    return t.isoformat(timespec='minutes') if t else None


def agents_line(f):
    """A round's agents in words: how many, their tokens, and how many of them have no figure."""
    n, gone = f['agents'], f['missing']
    return (f'{n} agent{"s" if n != 1 else ""}, ' + (f'{fmt_tokens(f["tokens"])} tokens' if f['tokens'] is not None else 'no token figure')
            + (f' ({gone} without a figure)' if gone and f['tokens'] is not None else '')
            + (' (at least: some use couldn’t be read)' if f['short'] else ''))


def asked_of(cards):
    """How many of a round's cards ask for a decision."""
    return sum(1 for c in cards if isinstance(c, dict) and c.get('mode', 'one') != 'none') if isinstance(cards, list) else None


def poster_seen(path):
    """The moment a film's still was taken at when its card was built, from the one still kept beside it; the record doesn't
    hold it. More than one, or none, and the default stands."""
    stem = os.path.splitext(path)[0]
    at = [m for m in (re.match(r'.*\.poster-(\d+)\.jpg$', f) for f in glob.glob(glob.escape(stem) + '.poster-*.jpg')) if m]
    return {'posterAt': int(at[0].group(1)) / 1000} if len(at) == 1 and not os.path.exists(stem + '.poster.jpg') else {}


def judged_media(d, o, cfg):
    """A picture or film as an earlier answer kept it (o: an option of that card), as a card holds one. None unless the folder
    still holds the very file the answer was given on (its hash, kept with the answer): another one would say the reviewer
    judged something they never saw."""
    path, q = inside(d, o['src']), Problems()
    if not (path and os.path.isfile(path) and isinstance(o.get('hash'), str) and sha1(path)[:12] == o['hash']):
        return None
    m = media_for(d, {'id': o['id'], 'media': o['src'], **poster_seen(path)}, None, 'an earlier decision', cfg, q)
    return {**m, 'id': o['id'], 'label': index_safe(str(o.get('label') or ''))} if m and not q.errors else None


def marks_sent(a, o):
    """The marks the reviewer drew on this picture (o: an option of the answered card) and sent with that answer, for the
    page to lay over it again. None where there are none, or they aren't that picture's or don't add up (markup_problem)."""
    m = a['markup'].get(o['id']) if isinstance(a.get('markup'), dict) else None
    if not (isinstance(m, dict) and m.get('src') == o['src']) or markup_problem({o['id']: m.get('strokes')}, {'options': [o]}):
        return None
    return m['strokes']


def sent_back(d, rnd, costs, cfg, room):
    """What the reviewer last judged on each card of this round, when that answer asked for something: Needs changes, or a
    pick with a note or a drawing on it. {card: {'round': its title, 'sentBack': Needs changes, 'picked': a picture itself was picked,
    'options': {the option now: the picture or film then, with the marks sent on it}}}, for the switch under a card's picture. The newest answer alone decides (Decide later, a note alone and one taken
    back say nothing): a card approved since, or whose file is gone or changed, shows as any other. It belongs to no answer
    and to no card's signature. room: how many files the artifact has left for them."""
    asks = {c['id']: [o for o in c['options'] if o['type'] != 'text'] for c in rnd['cards'] if c['mode'] != 'none'}
    out, files = {}, set()
    for rid, data in reversed(archived_rounds(d, costs)):
        sm = round_summary(data)
        for row in sm['rows']:
            if row['cat'] not in ('answer', 'conflict') or row['informs'] or not asks.get(row['id']):
                continue
            now, a = asks.pop(row['id']), data['answers'][row['id']]
            notes, saved = a.get('optionNotes') if isinstance(a.get('optionNotes'), dict) else {}, a.get('card') if isinstance(a.get('card'), dict) else {}
            opts = saved.get('options') or next((c.get('options') for c in data.get('cards') or [] if isinstance(c, dict) and c.get('id') == row['id']), None) or []
            opts = [o for o in opts if isinstance(o, dict) and isinstance(o.get('id'), str) and isinstance(o.get('src'), str)]
            # A drawing asks as a note does: of the option it lies on, or of the picture an own choice was about.
            drawn = {o['id'] for o in opts if marks_sent(a, o)}
            whole = row['verdict'] == 'changes' or bool(str(a.get('note') or '').strip()) or bool(drawn and not any(o['id'] in row['picks'] for o in opts))
            told = row['picks'] if whole else [i for i in row['picks'] if i in notes or i in drawn]
            if row['cat'] == 'conflict' or not told:
                continue
            judged = [o for o in opts if o['id'] in told] or [o for o in opts if row['picks'] and not any(q['id'] in row['picks'] for q in opts)]
            got = {}
            for o in judged:
                here = next((n for n in now if n['id'] == o['id']), now[0] if len(now) == len(judged) == 1 else None)
                m = judged_media(d, o, cfg) if here and here.get('hash') != o.get('hash') else None
                if m:
                    marks = marks_sent(a, o)
                    got[here['id']] = {**m, 'marks': marks} if marks else m
            need = {m[k] for m in got.values() for k in ('src', 'poster') if m.get(k)}
            if got and len(files | need) <= room:
                files |= need
                out[row['id']] = {'round': index_safe(sm['title'] or rid), 'sentBack': row['verdict'] == 'changes',
                                  'picked': any(o['id'] in told for o in judged), 'options': got}
    return out


def round_record(r, current, asked=None, pieces=None, detail=False, most=None):
    """One costs.json round, as the page draws it, with how much it held (decisions asked, pieces of work), so a big round
    is seen as a big one. Its agents are counted, and with detail listed (the newest round's more than an
    older one's) under neutral labels
    (round_spent), never named: a helper's name is the description Claude gave it, words from the conversation, and
    nothing on the page shows it."""
    f = round_figures(r)
    return {'id': r.get('round'), 'title': str(r.get('title') or r.get('round') or 'A round'), 'current': current,
            'started': iso(f['started']), 'startedGuessed': bool(f['started']) and r.get('startedFrom') == 'answers',
            'published': iso(f['published']), 'answered': iso(f['answered']),
            'tokens': f['tokens'], 'tokensMissing': f['missing'], 'partial': f['short'], 'agentCount': f['agents'], 'spent': round_spent(r, most) if detail else None,
            'agentMinutes': round(f['minutes'], 1) if f['minutes'] is not None else None,
            'listUsd': money_json(f['listUsd'].quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)) if f['listUsd'] is not None else None,
            'listMissing': f['listMissing'],
            'asked': r['asked'] if isint(r.get('asked')) else asked, 'pieces': pieces, 'break': str(r.get('break') or '') or None,
            'usageStart': f['u0'], 'usageEnd': f['u1'],
            'usd': money_json(f['usd'].quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)) if f['usd'] is not None else None,
            'note': str(r.get('notes') or r.get('note') or ''), 'cache': round_cache(r), 'thinking': round_thinking(r),
            'autoMode': {'server': r['autoMode']['server'], 'at': r['autoMode'].get('at')} if isinstance(r.get('autoMode'), dict) and r['autoMode'].get('server') in AUTO_MODE else None}


def load_work(d, p=None):
    path = os.path.join(d, 'work.json')
    if not os.path.exists(path):
        return {'items': []}
    data = read_json(path, 'work.json')
    if not isinstance(data, dict) or not isinstance(data.get('items', []), list):
        (p.error if p else die)('work.json needs "items": a list (supersteward.py work add makes one)')
        return {'items': []}
    data.setdefault('items', [])
    if p:
        check_parents(data['items'], p)
        check_after(data['items'], p)
        for x in data['items']:
            where = f'work.json: "{x.get("id")}"' if isinstance(x, dict) else 'work.json'
            if not isinstance(x, dict) or not ID.match(str(x.get('id') or '')) or not str(x.get('title') or '').strip():
                p.error(f'{where}: every item needs an id (letters, digits, - and _) and a title')
            elif x.get('status') not in WORK_STATUS:
                p.error(f'{where}: status must be one of {", ".join(WORK_STATUS)}')
            elif x['status'] == 'dropped' and not str(x.get('reason') or '').strip():
                p.error(f'{where}: dropped work needs a "reason", in a few words')
            elif (x.get('who') or {}).get('kind') not in (None,) + WHO_KINDS:
                p.error(f'{where}: who.kind must be one of {", ".join(WHO_KINDS)}')
            else:
                parse_evidence(x.get('evidence'), where, p)
                check_checks(x.get('checks'), where, p)
                check_now(x, where, p)
                for k, ok in WORK_FIGURES.items():
                    unfigured(where, x, (k,), p, ok)
    return data


def waits_in_circle(by, start, on):
    """Whether piece start, waiting for piece on, would come to wait for itself."""
    seen = set()
    while isinstance(on, str) and on in by and on not in seen:
        if on == start:
            return True
        seen.add(on)
        on = by[on].get('after') if by[on].get('status') == 'queued' else None
    return False


def check_after(items, p):
    """An Up next piece's `after` names the one it waits for: logged, another, and never round in a circle."""
    by = {x['id']: x for x in items if isinstance(x, dict) and isinstance(x.get('id'), str)}
    for i, x in by.items():
        on = x.get('after')
        if x.get('status') != 'queued' or on is None:
            continue
        if not isinstance(on, str) or on not in by or on == i:
            p.error(f'work.json: "{i}": "after" is the id of another logged piece of work it waits for')
        elif waits_in_circle(by, i, on):
            p.error(f'work.json: "{i}": "after" goes round in a circle')


def up_next(items):
    """The work agreed to that hasn't started, in the order it was given: its title, and the piece it still waits for
    (a wait on one that is over, or gone, is never carried)."""
    by = {x['id']: x for x in items if isinstance(x, dict) and x.get('id')}
    out = []
    for i, x in by.items():
        if x.get('status') == 'queued':
            on = by.get(x.get('after')) if isinstance(x.get('after'), str) else None
            out.append({'id': i, 'title': x.get('title'), **({'after': on['id']} if on and on is not x and on.get('status') not in OVER else {})})
    return out


def check_parents(items, p):
    """A helper names the piece that started it (`parent`): one that is logged, not itself, and not a helper itself."""
    byid = {x.get('id'): x for x in items if isinstance(x, dict)}
    for x in byid.values():
        par = x.get('parent')
        if par is None:
            continue
        where = f'work.json: "{x.get("id")}"'
        if not isinstance(par, str) or par not in byid:
            p.error(f'{where}: "parent" is the id of the logged piece of work that started it')
        elif par == x.get('id'):
            p.error(f'{where}: "parent" is another piece of work, not itself')
        elif byid[par].get('parent') is not None:
            p.error(f'{where}: its parent "{par}" is itself a helper; a helper sits under the piece at the top, one level deep')


WORK_FIELDS = ('id', 'title', 'status', 'round', 'who', 'model', 'effort', 'context', 'tokens', 'minutes', 'git', 'started',
               'expect', 'updated', 'ended', 'note', 'summary', 'next', 'reason', 'checks', 'findings', 'reopened', 'code', 'evidence',
               'phase', 'step', 'since', 'steps', 'waitingSince', 'progress', 'parent')


def decision_stats(d):
    """What the answered rounds add up to: decisions asked and answered, picks that went with Claude's, "None of these",
    answers given in a note (the reviewer said the note is the answer), decisions left for later, and decisions asked
    again in a later round (the same card id). A note alone, a withdrawn answer or two different answers are not answers.
    Each answer is counted against the card it answered, as it kept it (Claude's pick then), never today's. Counts, not
    scores."""
    folder = os.path.join(d, 'rounds')
    names = sorted(f for f in os.listdir(folder) if f.endswith('-answered.json')) if os.path.isdir(folder) else []
    if not names:
        return None
    st = {'rounds': 0, 'asked': 0, 'answered': 0, 'picked': 0, 'withPick': 0, 'matched': 0, 'noneFit': 0, 'noteOnly': 0, 'later': 0}
    seen = {}
    for name in names:
        try:
            with open(os.path.join(folder, name), encoding='utf-8') as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(data, dict):
            continue
        st['rounds'] += 1
        answers = data.get('answers') if isinstance(data.get('answers'), dict) else {}
        # The cards asked then: those the file lists, and any answered card that has since gone from the round.
        cards = [c for c in data.get('cards') or [] if isinstance(c, dict) and c.get('id')]
        listed = {c['id'] for c in cards}
        cards += [{'id': k, **(x['card'] if isinstance(x.get('card'), dict) else {})} for k, x in answers.items() if isinstance(x, dict) and k not in listed]
        for c in cards:
            seen.setdefault(c['id'], {'title': str(c.get('title') or c['id']), 'rounds': 0})['rounds'] += 1
            a = answers.get(c['id']) if isinstance(answers.get(c['id']), dict) else {}
            shot = a['card'] if isinstance(a.get('card'), dict) else None
            c = {**c, 'mode': shot.get('mode'), 'pick': shot.get('pick')} if shot and shot.get('mode') in MODES \
                else {**c, 'pick': None} if a else c   # an answer with no copy of its card: what Claude suggested then is unknown
            if c.get('mode', 'one') == 'none':
                continue
            st['asked'] += 1
            picks = [x.get('id') for x in a.get('picked') or [] if isinstance(x, dict)]
            verdict, kind = a.get('verdict'), a.get('kind')
            in_note = bool(a.get('useNote') and a.get('note'))
            if kind == 'later' or (kind is None and verdict == 'later'):     # put off: not answered yet
                st['later'] += 1
                continue
            if kind in ('note', 'withdrawn', 'conflict'):                   # not an answer
                continue
            if kind == 'answer' or picks or verdict == 'none' or in_note:
                st['answered'] += 1
            else:
                continue
            if verdict == 'none':
                st['noneFit'] += 1
                if c.get('pick'):                      # none of the options, Claude's pick among them
                    st['withPick'] += 1
            elif picks:
                st['picked'] += 1
                if c.get('pick'):                      # only a card with Claude's pick can go with it
                    st['withPick'] += 1
                    st['matched'] += 1 if c['pick'] in picks else 0
            elif in_note:
                st['noteOnly'] += 1
    rework = [{'id': k, 'title': v['title'], 'rounds': v['rounds']} for k, v in seen.items() if v['rounds'] > 1]
    st['reworkCount'], st['rework'] = len(rework), rework[:10]
    return st


def worked_minutes(spans, waits, now):
    """How long these stretches come to, in minutes; one still open runs to now, the time of the record, as nothing after
    it says the work went on. A task left open as the page was published isn't known to have been worked on until the
    answers, so that wait (published, answered or None) isn't its time, as in round_time. One that ended before the
    answers, or began while the page waited, was worked on then: its record says so."""
    total = dt.timedelta()
    for a, z in spans:
        end = z or now
        held = [(p, q or now) for p, q in waits if a <= p < end and (q <= end if q else not z)]
        total += max(end - a, dt.timedelta()) - sum((max(q - p, dt.timedelta()) for p, q in held), dt.timedelta())
    return round(max(total.total_seconds(), 0) / 60, 1)


def work_links(x, root, repo, cache=None, waits=(), now=None, heard=None):
    """A piece of work as the page shows it: its changed files and its own code links. A file links to the host only
    where the host has it: at the commit the remote holds for the branch (or the base, once merged), so a file added
    in commits not pushed yet shows without a link, as only on this computer."""
    # How long it was worked on, in minutes, where the record kept each stretch: never the time it waited or was closed.
    kept = [(parse_time(w[0]), parse_time(w[1])) for w in x['worked'] if isinstance(w, list) and len(w) == 2] if isinstance(x.get('worked'), list) else None
    # Beside a plan, also the stretch it is in, up to this record, and none of the reviewer's waits (worked_minutes).
    plan, on = planned(x.get('expect')), parse_time(x.get('resumed') if kept is not None else x.get('started')) if x.get('status') in NOW_STATUS else None
    x = {k: x[k] for k in WORK_FIELDS if k in x}
    if kept is not None or (plan and on):
        spans = [(a, z) for a, z in kept or () if a and z and z > a]
        x['active'] = worked_minutes(spans + ([(on, None)] if plan and on else []), waits if plan else (), now or dt.datetime.now().astimezone())
        # Beside it, the same up to when the task was last heard from (heard): where the page finds it quiet, the silence
        # isn't known to be work.
        if plan and on and heard:
            # An answer that came after it hadn't come yet: up to then that wait was still open.
            then = worked_minutes(spans + [(on, None)], [(p, q if q and q <= heard else None) for p, q in waits], heard)
            if then < x['active'] - 0.5:
                x['activeHeard'] = then
    if x.get('model'):
        x['model'] = friendly_model(x['model'])
    at_commit = checks_commit(x.get('checks'), x.get('git'))
    if at_commit == 'older':
        x['checksStale'] = True
    elif at_commit == 'head':
        x['checksAt'] = 'head'           # the run is tied to the commit Details names
    if 'evidence' in x:
        ev = parse_evidence(x['evidence'], 'work', Problems())
        if ev:
            x['evidence'] = ev
        else:
            del x['evidence']
    g = dict(x.get('git') or {})
    branch, merged = g.get('branch'), bool(g.get('merged')) or ((g.get('pr') or {}).get('state') == 'MERGED')
    ref = (g.get('base') or 'main') if merged else branch
    cache = {} if cache is None else cache
    if root:
        sha, files = remote_tree(root, ref, cache) if ref and repo else (None, None)
        has = lambda f: bool(sha and files is not None and f in files)
        at = sha
    else:                                  # a copied folder: the last refresh's word stands, pushed or not
        there = True if merged else (True if g.get('pushed') else None) if branch else None
        has = lambda f: bool(there and repo)
        at = ref
    ch = g.get('changes')
    if isinstance(ch, dict):
        ch = dict(ch)
        ch['list'] = [{**f, **({'url': blob_url(repo, at, f['path'])} if has(f['path']) and not f.get('gone') else
                               {'local': True} if not f.get('gone') and repo else {})}
                      for f in ch.get('list') or [] if isinstance(f, dict) and isinstance(f.get('path'), str)]
        if at and not merged and branch and repo and repo.get('kind') == 'github' and (root is None and has('') or root and sha):
            ch['url'] = f'{repo["web"]}/compare/{quote(g.get("base") or "main", safe="/")}...{quote(at, safe="/")}'
        g['changes'] = ch
        x['git'] = g
    if isinstance(x.get('code'), list):
        hint = (True if merged else bool(g.get('pushed'))) if branch else None
        x['code'] = [resolve_code(e, root, repo, e.get('ref') or ref, None if e.get('ref') else hint, cache)
                     for e in x['code'] if isinstance(e, dict) and e.get('path')]
    return x


def round_order(costs, rnd):
    """Every round in the time and cost history, in order and uncapped, this one last when it isn't there yet: the page
    knows from it whether a round is older than the one it shows."""
    out = []
    for r in costs.get('rounds') or []:
        if isinstance(r, dict) and isinstance(r.get('round'), str) and r['round']:
            x = rnd['id'] if r['round'] == rnd['title'] else r['round']
            if x not in out:
                out.append(x)
    return out if rnd['id'] in out else out + [rnd['id']]


def next_seq(d, now=None):
    """The progress record's place in order: one more than the last one written here, and never behind the clock in ms,
    so two records of the same second are told apart and a clock that once ran ahead never takes the order back. now: the
    clock a build reads once, for both of its builds."""
    last = 0
    try:
        with open(os.path.join(d, 'out', 'progress.json'), encoding='utf-8') as f:
            rec = json.load(f)
        last = rec['seq'] if isinstance(rec, dict) and isint(rec.get('seq')) else 0
    except (OSError, json.JSONDecodeError):
        pass
    return max(last + 1, int((now or dt.datetime.now()).timestamp() * 1000))


def archived_rounds(d, costs=None):
    """The answered rounds' files, oldest first: by when they were answered, then in the time and cost history's order."""
    folder = os.path.join(d, 'rounds')
    order = [r.get('round') for r in (costs or {}).get('rounds') or [] if isinstance(r, dict)]
    out = []
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith('-answered.json'):
            continue
        try:
            with open(os.path.join(folder, name), encoding='utf-8') as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(data, dict):
            rid = str(data.get('id') or name[:-len('-answered.json')])
            ans = data.get('answered')
            t = parse_time(ans.get('at')) if isinstance(ans, dict) else None
            out.append((t.timestamp() if t else 0, order.index(rid) if rid in order else len(order), rid, data))
    return [(rid, data) for _, _, rid, data in sorted(out, key=lambda x: x[:3])]


def left_for_later(d, costs, here=()):
    """Cards whose last answer, in any round, is Decide later or, on a verdict card, Needs changes, and that aren't in
    this round (here): what to bring back if it still matters. Nothing is carried into the new card's answer: the
    reviewer answers it afresh (the page shows what they said before: card_history)."""
    last = {}
    for rid, data in archived_rounds(d, costs):
        cards = {c['id']: c for c in data.get('cards') or [] if isinstance(c, dict) and isinstance(c.get('id'), str)}
        answers = data.get('answers') if isinstance(data.get('answers'), dict) else {}
        changes = {r['id'] for r in round_summary(data)['rows'] if r['verdict'] == 'changes'}
        for cid, a in answers.items():
            if isinstance(a, dict):
                kind = 'changes' if cid in changes else a.get('kind') or ('later' if a.get('verdict') == 'later' else 'answer')
                note = a.get('note') if isinstance(a.get('note'), str) else ''
                last[cid] = {'id': cid, 'round': rid, 'kind': kind, 'title': str(cards.get(cid, {}).get('title') or cid), 'note': note}
    return [x for x in last.values() if x['kind'] in ('later', 'changes') and x['id'] not in here]


def card_history(d, current=None, costs=None):
    """What the reviewer said each time a card was asked before this round, by card id, oldest first: the round's
    title, the outcome, their note and their version of a wording (keys and home folders removed). The page shows it on a card asked again under
    the same id; nothing in it is picked or sent for them. A card that only informed (`mode: "none"`, such as What I
    heard from you, which keeps its id every round) asked nothing, so it is never history: its notes stay in its saved
    round and are never shown as what was said before on another round's card."""
    if costs is None:
        try:
            with open(os.path.join(d, 'costs.json'), encoding='utf-8') as f:
                costs = json.load(f)
        except (OSError, json.JSONDecodeError):
            costs = {}
    out = {}
    for rid, data in archived_rounds(d, costs if isinstance(costs, dict) else {}):
        if rid == current:
            continue
        sm = round_summary(data)
        answers = data.get('answers') if isinstance(data.get('answers'), dict) else {}
        informs = {c.get('id') for c in data.get('cards') or [] if isinstance(c, dict) and c.get('mode') == 'none'}
        for r in sm['rows']:
            if r['id'] in informs:
                continue
            a = answers.get(r['id']) if isinstance(answers.get(r['id']), dict) else {}
            if not a:
                continue
            note = a.get('note') if isinstance(a.get('note'), str) else ''
            own = [index_safe(p['version']) for p in a.get('picked') or [] if isinstance(p, dict) and isinstance(p.get('version'), str)]
            out.setdefault(r['id'], []).append({'round': index_safe(sm['title'] or rid), 'outcome': index_safe(r['outcome']),
                                                'note': index_safe(note.strip()),
                                                **({'versions': own} if own else {})})
    return out


SHOW_ALT = {'before': 'beforeAlt', 'after': 'afterAlt'}     # what a piece's picture or film shows, beside the file it is


def work_media(d, x, cfg, p):
    """What a piece of work shows, checked as a card's media is: after, or before and after, both films or both stills."""
    show, where = x.get('show'), f'work.json: "{x.get("id")}"'
    if show is None:
        return None
    if not isinstance(show, dict) or not show.get('after') or set(show) - {'before', 'after', *SHOW_ALT.values()}:
        p.error(f'{where}: "show" holds "after", and "before" beside it where there is one, each with what it shows ("afterAlt", "beforeAlt")')
        return None
    out = {k: media_for(d, {'id': k, 'media': show[k]}, None, f'{where}, {k}', cfg, p) for k in ('before', 'after') if k in show}
    if not all(out.values()):
        return None
    if len({m['type'] for m in out.values()}) > 1:
        p.error(f'{where}: before and after must both be films or both be stills')
        return None
    out = {k: {**m, **alt_of(show, where, p, SHOW_ALT[k])} for k, m in out.items()}
    ask_alt(where, [k for k, m in out.items() if not m.get('alt')], p, '"beforeAlt" and "afterAlt", one plain line each')
    return out


def checks_commit(checks, g):
    """Where a recorded check run stands against the branch head stored by refresh: 'head' (it ran at the latest commit),
    'older' (the branch has moved on) or None (unknown: free text, a missing rev or a missing head). Never blocks."""
    if not (isinstance(checks, dict) and isinstance(g, dict)):
        return None
    rev, head = checks.get('rev'), g.get('head')
    if not (isinstance(rev, str) and isinstance(head, str)):
        return None
    commit = re.compile(r'^[0-9a-f]{7,40}$')
    rev, head = rev.strip().lower(), head.strip().lower()
    if not (commit.match(rev) and commit.match(head)):
        return None
    return 'head' if head[:len(rev)] == rev or rev[:len(head)] == head else 'older'


def shown_there(d, work):
    """For a sync: each piece's before and after, only where the artifact holds those very files (published.json). Returns
    them with the ids of the pieces whose media waits for the next publish."""
    state = read_published(d)
    shows, waiting = {}, []
    for x in keep_work([x for x in work.get('items') or [] if isinstance(x, dict) and x.get('id')]):
        show = x.get('show')
        if not isinstance(show, dict):
            continue
        held = {}
        media = {k: v for k, v in show.items() if k in SHOW_ALT}
        for k, src in media.items():
            m, path = state['shown'].get(src) if isinstance(src, str) else None, inside(d, src)
            if m and path and os.path.isfile(path) and sha1(path) == state['files'].get(src):
                held[k] = {**{f: v for f, v in m.items() if f != 'alt'}, **alt_of(show, k, Problems(), SHOW_ALT[k])}     # its words are the record's, as they are now
        if media and len(held) == len(media):
            shows[x['id']] = held
        else:
            waiting.append(x['id'])
    return shows, waiting


def agent_marks(work):
    """The number each agent has, by its name (the main session by its kind): the one it was given when it was first logged
    (work.json's "marks"), else the next one free, in the order the pieces name them. The page draws it as the agent's mark,
    so it never changes, whoever comes or goes."""
    kept = work.get('marks') if isinstance(work.get('marks'), dict) else {}
    marks = {k: n for k, n in kept.items() if isinstance(n, int) and not isinstance(n, bool) and n >= 0}
    for x in work.get('items') or []:
        k = agent_key(x.get('who')) if isinstance(x, dict) else ''
        if k and k not in marks:
            marks[k] = max(marks.values(), default=-1) + 1
    return marks


def agent_key(who):
    """Which agent a piece of work names: the same one wherever the name is; '' where it names none."""
    who = who if isinstance(who, dict) else {}
    return 'main' if who.get('kind') == 'main' else who['name'].strip() if isinstance(who.get('name'), str) else ''


def save_work(d, work):
    marks = agent_marks(work)
    write_json(os.path.join(d, 'work.json'), {**work, **({'marks': marks} if marks else {})})


def keep_work(items):
    """The pieces the live record holds, in their order: every unfinished one first, then the finished ones that finished
    last (`ended`, or `updated` where a record has none). One not started yet is not among them (up_next)."""
    items = [x for x in items if x.get('status') != 'queued']
    if len(items) <= WORK_MAX:
        return items
    over = lambda x: x.get('status') in ('done', 'dropped')
    when = lambda i: (lambda t: t.timestamp() if t else 0)(parse_time(items[i].get('ended') or items[i].get('updated')))
    ranked = sorted(range(len(items)), key=lambda i: (over(items[i]), -when(i), -i))
    return [items[i] for i in sorted(ranked[:WORK_MAX])]


def fit_agents(rec):
    """The record, with room left in the one db document that holds it: while it is near the db's limit, the oldest round
    that still says when each task ran gives that up, then the oldest that still lists its agents gives up the list. Their
    number, and every figure of the round, stay."""
    size = lambda x: len(json.dumps(x, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
    over = size(rec) - DB_DOC_MAX * 0.75
    for r in rec['rounds'][:-1]:
        if over > 0 and r.get('lanes'):
            over -= size(r['lanes']) - size(None)
            r['lanes'] = None
    for r in rec['rounds'][:-1]:
        if over <= 0:
            return rec
        held = r.get('spent')
        if held and held['who']:
            before = size(held)
            held['more'] += len(held['who'])
            held['who'] = []
            over -= before - size(held)
    return rec


def progress_data(d, cfg, rnd, costs, work, card_ids=None, sigs=None, shows=None, now=None):
    """Everything the page draws from the record: work in flight, each round's time and cost, this week's limit, budgets and
    the answered rounds; and for Review, every answer Claude knows for each card with what it replaced (entries), the
    cards whose latest answer Claude replied to (settled), those left for later with words from Claude (told), those whose action Claude recorded as run or not (ran) and each card's signature as published (sigs; a build passes
    its own). shows is each piece's checked before and after, by id; now, the build's own clock. The page shows this as built, and the same record from the db (supersteward.py sync) when its seq is
    greater."""
    root = git(['rev-parse', '--show-toplevel'], d)
    repo = repo_web(root, cfg)
    saved = dict(archived_rounds(d, costs))
    held = {rid: asked_of(data.get('cards')) for rid, data in saved.items()}
    held[rnd['id']] = asked_of(rnd.get('cards'))
    every, marks = [x for x in work.get('items') or [] if isinstance(x, dict) and x.get('id')], agent_marks(work)
    # Work not started goes beside the rest, under a key of its own: a round, its cost and every count leave it out, and
    # a page one version older draws the record as it did.
    logged, queued = [x for x in every if x.get('status') != 'queued'], up_next(every)
    rounds, waits, at = [], [], (now or dt.datetime.now()).astimezone()
    kept = [r for r in costs.get('rounds') or [] if isinstance(r, dict)]
    for r in kept:
        current = r.get('round') in (rnd['id'], rnd['title'])
        rid = rnd['id'] if current else r.get('round')
        p, q = parse_time(r.get('published')), parse_time(r.get('answered'))
        if p and (q >= p if q else current and not r.get('answered')):
            waits.append((p, q))
        rounds.append({**round_record(r, current, held.get(rid), sum(1 for x in logged if x.get('round') == rid) or None, detail=True, most=WHO_MAX if r is kept[-1] else WHO_OLD),
                       'tasks': round_tasks(r, logged, {x['id'] for x in keep_work(logged)}), 'time': round_time(r, logged, current, at),
                       'lanes': round_lanes(r, logged, current, at, {x['id'] for x in keep_work(logged)})})
    cache = {}
    shows = shows or {}
    # When each task, or a helper of it, was last heard from: the latest of their updates.
    heard = {}
    for x in logged:
        t = parse_time(x.get('updated'))
        for key in (x['id'], x.get('parent')) if t else ():
            if isinstance(key, str) and (key not in heard or t > heard[key]):
                heard[key] = t
    # A figure that can't be true goes as none (load_work and load_costs say which).
    items = [{**{k: v for k, v in work_links(x, root, repo, cache, waits, at, heard.get(x['id'])).items() if k not in WORK_FIGURES or WORK_FIGURES[k](v) is not None},
              **({'who': {**x['who'], 'mark': marks[agent_key(x['who'])]}} if agent_key(x.get('who')) else {}),
              **({'show': shows[x['id']]} if x['id'] in shows else {})} for x in keep_work(logged)]
    weekly = costs.get('weekly') if isinstance(costs.get('weekly'), dict) else None
    weekly = {**weekly, 'percent': share(weekly.get('percent'))} if weekly else None
    updated = at.isoformat(timespec='seconds')
    entries, settled, _, _, ran, told = answer_marks(d, rnd['id'], card_ids)
    # published: sigs say how the cards were published, so none of them means every card went, not that nobody knows.
    published = sigs is not None or read_published(d).get('round') == rnd['id']
    return fit_agents({'seq': next_seq(d, now), 'updated': updated, 'round': rnd['id'], 'rounds': rounds[-ROUNDS_MAX:], 'order': round_order(costs, rnd),
            'totals': {'work': len(logged), 'rounds': len(rounds), **({'upNext': len(queued)} if queued else {})}, 'work': items,
            **({'upNext': queued[:WORK_MAX]} if queued else {}), 'weekly': weekly, 'budgets': cfg['budgets'], 'decisions': decision_stats(d), 'entries': entries,
            'settled': settled, 'told': told, 'ran': ran, 'sigs': published_sigs(d, rnd['id']) if sigs is None else sigs, 'published': published, 'note': str(costs.get('note') or '')})


def pane_record(d, rnd, cards, progress, now=None):
    """out/pane.json: the small record the optional read-only pane (plugins/supersteward-pane) draws beside the chat. The
    round's decisions on the page (none before the round is published: a card only in round.json is on no page), each
    with where its answer stands as Claude has read it (open: no answer read yet, which may be one the reviewer sent and
    Claude hasn't read; sent; chat: accepted in chat; settled: Claude replied; later; withdrawn; conflict: two answers;
    changed: the card on the page changed since the answer, as the page says) and what was decided, never a note's words
    (round_summary); the work that isn't dropped; the round's cost, a figure nobody recorded as None, never 0, and this
    week's limit only while its week lasts (now: the build's clock), with when it resets; and the page's https link. The
    pane only reads it: answers go through the page alone."""
    data = None
    try:
        with open(os.path.join(d, 'rounds', f'{rnd["id"]}-answered.json'), encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError):
        pass
    v3 = isinstance(data, dict) and isinstance(data.get('answered'), dict) and data['answered'].get('v') == 3
    rows = {r['id']: r for r in round_summary(data)['rows']} if v3 else {}
    per = entries_by_card(archived_subs(data)) if v3 else {}
    # The cards as the page shows them (progress_data: what this build will publish, else what was published).
    sigs, published = progress.get('sigs') or {}, bool(progress.get('published'))
    shown = read_published(d).get('cards') or {}
    decisions = []
    for c in cards if published else []:
        if not (isinstance(c, dict) and isinstance(c.get('id'), str) and c['id']) or (sigs and c['id'] not in sigs):
            continue
        r = rows.get(c['id'])
        cat = r['cat'] if r else 'none'
        if c.get('mode') == 'none' and cat != 'answer':
            continue                      # nothing to decide, and no note: nothing to show
        heads = heads_of(per.get(c['id'], []))
        top = latest_of(heads)
        if cat in ('conflict', 'withdrawn'):
            state = cat
        elif cat in ('answer', 'note', 'later') and top and top[1].get('sig') and sigs.get(c['id']) and top[1]['sig'] != sigs[c['id']]:
            state = 'changed'             # as the page: the answer was given against another card than the one it shows
        elif cat == 'later':
            state = cat
        elif cat in ('answer', 'note'):
            state = 'settled' if settled_of(heads) else 'chat' if top and top[0]['source'] == 'chat' else 'sent'
        else:
            state = 'open'
        # Its title as the page shows it (sync: the published copy; build: the card being built).
        title = ((shown.get(c['id']) or {}).get(sigs.get(c['id'])) or {}).get('title') or c.get('title')
        decisions.append({'id': c['id'], 'title': one_line(title or c['id']), 'state': state,
                          'outcome': r['outcome'] if r and state != 'open' else ''})
    work = [{k: x[k] for k in ('id', 'title', 'status', 'parent') if x.get(k) is not None}
            for x in progress['work'] if x.get('status') != 'dropped']
    cur = next((r for r in progress['rounds'] if r.get('current')), None)
    # This week's limit as the page's chip: gone once its week has reset; the pane hides it itself when that passes later.
    wk = progress.get('weekly') or {}
    resets = parse_time(wk.get('resetsAt'))
    over = resets is not None and resets <= (now or dt.datetime.now(dt.timezone.utc))
    cost = {'round': cur['title'] if cur else rnd['title'], 'tokens': cur['tokens'] if cur else None,
            'tokensMissing': cur['tokensMissing'] + cur['partial'] if cur else 0, 'agentMinutes': cur['agentMinutes'] if cur else None,
            'usd': cur['usd'] if cur else None, 'listUsd': cur['listUsd'] if cur else None,
            'weekly': None if over else wk.get('percent'), 'weeklyResets': wk['resetsAt'] if resets and not over else None}
    url = read_published(d).get('url')
    return {'v': 1, 'updated': progress['updated'], 'round': {'id': rnd['id'], 'title': rnd['title']},
            'url': url if isinstance(url, str) and url.startswith('https://') else None, 'published': published,
            'decisions': decisions, 'work': work, 'cost': cost}


def send_time(v):
    """A time in ms as the page saves it (a receipt, never an order), or 0: never a flag, an infinity or text."""
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v > 0 else 0


def search_text(cfg):
    return ('A review page for work done with Claude: decisions to answer with films, pictures and Claude\'s pick, notes typed '
            'or spoken and improved by Claude, sent back in one go; the work in progress with its branches, pull requests, '
            'changed files and checks; and the time, tokens and weekly limit each round took. Like a design review and a '
            'usage dashboard in one.\n')


# ---------------------------------------------------------------- what must never be on the page

# A key or a token, by the shape its maker gives it. Whole words only, and long enough that prose never matches.
SECRET_SHAPES = (
    ('an API key', re.compile(r'\bsk-(?=[A-Za-z0-9_-]*[0-9])(?:ant-|proj-|or-)?[A-Za-z0-9_-]{20,}')),
    ('a GitHub token', re.compile(r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})')),
    ('a GitLab token', re.compile(r'\bglpat-[A-Za-z0-9_-]{20,}')),
    ('an AWS key', re.compile(r'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b')),
    ('a Google key', re.compile(r'\bAIza[A-Za-z0-9_-]{35}')),
    ('a Slack token', re.compile(r'\bxox[abeoprs]-[A-Za-z0-9-]{10,}')),
    ('a Stripe key', re.compile(r'\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}')),
    ('an npm token', re.compile(r'\bnpm_[A-Za-z0-9]{36}')),
    ('a Hugging Face token', re.compile(r'\bhf_[A-Za-z0-9]{30,}')),
    ('a signed web token', re.compile(r'\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}')),
    ('a private key', re.compile(r'-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----')),
)
# A path that names someone's home folder, or this computer's temporary folders. /Users/you and the like name nobody, and
# neither do a web app's own routes: /users/123 is in small letters, and /home/settings goes no deeper.
PATH_SHAPES = re.compile(r'(?<![\w.~-])/Users/(?!(?:you|me|user|username|name|yourname|your-name|Shared)\b|[<{$.])[^/\s"\'<>`\\]+'
                         r'|(?<![\w.~-])/home/(?!(?:you|me|user|username|name|yourname|your-name)\b|[<{$.])[^/\s"\'<>`\\]+(?=/)'
                         r'|(?<![\w.~-])/(?:private/(?:tmp|var)|var/folders)/[^/\s"\'<>`\\]+'
                         r'|\b[A-Za-z]:\\+[Uu]sers\\+(?!(?:you|user|username|name)\b|[<{$%])[^\\\s"\'<>`]+')
SECRET_MIN = 8                     # a shorter value in a --secrets file (a port, "true") is in too many plain words


def secret_values(path):
    """The values of a NAME=value file (.env), by name, to look for on the page. They are never printed or kept."""
    out = {}
    try:
        with open(path, encoding='utf-8') as f:
            lines = f.read().splitlines()
    except (OSError, UnicodeDecodeError):
        die(f'cannot read the --secrets file {show(path)}')
    for line in lines:
        m = re.match(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*?)\s*$', line)
        if m:
            v = m.group(2)
            v = v[1:-1] if len(v) > 1 and v[0] == v[-1] and v[0] in '"\'' else re.sub(r'\s+#.*$', '', v)
            if len(v) >= SECRET_MIN:
                out[m.group(1)] = v
    return out


def leaks_in(text, allow=(), secrets=None):
    """What one piece of text gives away, as {(kind, value)}: keys, home folders and the given secrets, also where the
    text has them written for JSON, HTML or a web address."""
    forms = {text}
    for _ in range(2):                 # twice: a file holds what is already written for JSON inside JSON
        forms |= {f(s) for s in forms for f in (html.unescape, unquote, lambda s: re.sub(r'\\([/"\\])', r'\1', s))}
    out = set()
    for s in forms:
        for kind, shape in SECRET_SHAPES:
            out.update((kind, m.group()) for m in shape.finditer(s))
        out.update(('a home or temporary folder on a computer', m.group()) for m in PATH_SHAPES.finditer(s)
                   if not any(a and (m.group() == a or m.group().startswith(a.rstrip('/') + '/')) for a in allow))
        out.update((f'the value of {name}', v) for name, v in (secrets or {}).items() if v in s)
    return out


def allowed_paths(d):
    """The paths config.json lets the page show; none where there is no config."""
    return load_config(d, Problems())['allowPaths'] if os.path.exists(os.path.join(d, 'config.json')) else []


def check_leaks(d, data, cfg, p, secrets=None):
    """Every string that would go on the page, looked through before anything is written: whoever the page is shared with can
    read it. Says the file and line it came from and what kind of thing it is, never the value. The reviewer's own answers
    (entries) are left out: they wrote them on the page, so the page's db has them already."""
    found = {}

    def walk(v, at):
        if isinstance(v, str):
            for x in leaks_in(v, cfg['allowPaths'], secrets):
                found.setdefault(x, at)
        elif isinstance(v, dict):
            for k, x in v.items():
                if not (k == 'entries' and at in ('', 'progress')):
                    walk(k, at)
                    walk(x, f'{at}.{k}' if at else str(k))
        elif isinstance(v, (list, tuple)):
            for i, x in enumerate(v):
                walk(x, f'{at}[{i}]')
    walk(data, '')
    if not found:
        return
    places = {}
    for name in ('config.json', 'round.json', 'work.json', 'costs.json'):
        try:
            with open(os.path.join(d, name), encoding='utf-8') as f:
                for n, line in enumerate(f, 1):
                    for x in leaks_in(line, cfg['allowPaths'], secrets) & set(found):
                        places.setdefault(x, []).append(f'{name}:{n}')
        except (OSError, UnicodeDecodeError):
            continue
    said = {f'{where} {kind}' for (kind, v), at in found.items() for where in places.get((kind, v)) or [f'on the page, {at}:']}
    for x in sorted(said):
        p.error(x)
    print('This would be on the page, and whoever it is shared with can read it. Take it out (a path: write it from the repository\'s '
          'folder), then run this again. A path that is fine to show goes in config.json, "allowPaths".')


# ---------------------------------------------------------------- build

# What the page's script is made of: words, numbers, strings and marks. Regular expressions and template literals are read apart (tighten).
SCRIPT_SPACE = re.compile(r'(?:\s+|//[^\n]*|/\*.*?\*/)+', re.S)
SCRIPT_TOKEN = re.compile(r'''(?P<word>[A-Za-z_$][\w$]*|\d[\w.]*|\.\d\w*)|(?P<str>'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")'''
                      r'|(?P<mark>=>|\.\.\.|\?\.|\+\+|--|&&|\|\||\?\?|[-+*%&|^!~?:=<>.,;()\[\]{}])', re.S)
SCRIPT_REGEX = re.compile(r'/(?:[^/\\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+/[a-z]*')
SCRIPT_TEMPLATE = re.compile(r'(?:[^`\\$]|\\.|\$(?!\{))*(?:`|\$\{)', re.S)
SCRIPT_BEFORE_REGEX = {'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield', 'instanceof'}
SCRIPT_GOES_ON = set('([{,;:?=<>!~&|^%*+-/.') | {'=>', '&&', '||', '??', '...', '?.'}      # nothing ends after one of these
SCRIPT_CARRIES_ON = set(')]},;:?=<>&|^%*.') | {'=>', '&&', '||', '??', '?.'}               # and nothing begins with one of these


def js_tokens(js):
    """A script's tokens in order, as (kind, text, whether a line break came before it). What stands inside ${} is read as
    script; the raw text around it is a token of its own."""
    out, i, line, depth, heads, tested = [], 0, False, [], [], False      # heads: whether each open ( follows if, for or while
    while i < len(js):
        m, c = SCRIPT_SPACE.match(js, i), js[i]
        if m:
            line, i = line or '\n' in m.group(), m.end()
            continue
        kind, last = None, out[-1] if out else ('mark', ';', False)
        if c == '`' or (c == '}' and depth and not depth[-1]):
            if c == '}':
                depth.pop()
            kind, m = 'raw', SCRIPT_TEMPLATE.match(js, i + 1)
            if m and m.group().endswith('${'):
                depth.append(0)
        elif c == '/':
            if last[1] == '}':
                raise ValueError(f'a / right after a }} can be a division or a pattern: put the value in brackets, at {js[i:i + 60]!r}')
            ends = last[0] in ('str', 'regex') or last[1] == ']' or (last[1] == ')' and not tested) or last[1].endswith('`') or (last[0] == 'word' and last[1] not in SCRIPT_BEFORE_REGEX)
            kind, m = ('mark', re.compile('/').match(js, i)) if ends else ('regex', SCRIPT_REGEX.match(js, i))
        else:
            m = SCRIPT_TOKEN.match(js, i)
            kind = m and m.lastgroup
            if depth and c in '{}':
                depth[-1] += 1 if c == '{' else -1
            if c == '(':
                heads.append(last[1] in ('if', 'for', 'while') or [t[1] for t in out[-2:]] == ['for', 'await'])
            elif c == ')':
                tested = bool(heads) and heads.pop()
        if not m:
            raise ValueError(f'could not read the page\'s script at {js[i:i + 60]!r}')
        out.append((kind, js[i:m.end()], line))
        i, line = m.end(), False
    return out


def tighten(js):
    """The page's script without what only its readers need: comments, indentation and spaces. A line break stays wherever it
    may be what ends a statement, so nothing rests on guessing where one ends. Names stay whole: an error still says where."""
    out, before = [], ('mark', ';', False)
    for t in js_tokens(js):
        (kind, text, line), (was, last, _) = t, before
        opens, closes = last in SCRIPT_GOES_ON or last.endswith('${'), text in SCRIPT_CARRIES_ON or (kind == 'raw' and text[0] == '}')
        if line and not (was in ('mark', 'raw') and opens) and not (kind in ('mark', 'raw') and closes and last not in ('return', 'break', 'continue')):
            out.append('\n')
        elif (was in ('word', 'regex') and kind == 'word') or (kind != 'raw' and last[-1] + text[0] in ('++', '--', '//', '/*', '<!')) or (was == 'word' and last[0].isdigit() and text[0] == '.'):
            out.append(' ')
        out.append(text)
        before = t
    return ''.join(out)


LIGHT_FROM = 100_000          # bytes: a smaller picture isn't worth a second look
LIGHT_PATCH, LIGHT_POINT = 1, 24      # of 255: how far any 16 px square, on average, and any one point of a copy may be off
PNG_KEEPS = (b'iCCP', b'sRGB', b'gAMA', b'cHRM', b'cICP', b'eXIf', b'pHYs')       # what says how its colours and size are meant


def png_chunks(data):
    """A PNG's chunks as (name, whole chunk), or None for a file that isn't one."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        return None
    out, i = [], 8
    while i + 12 <= len(data):
        n = int.from_bytes(data[i:i + 4], 'big') + 12
        out.append((data[i + 4:i + 8], data[i:i + n]))
        i += n
    return out


def off_by(path, made, tmp):
    """How far a copy is from its picture where it is furthest, see-through part included, of 255: (its worst 16 px square
    on average, its worst point). An average over the whole picture would hide a small spot gone wrong on a white page."""
    raws = [os.path.join(tmp, n) for n in ('squares', 'points')]
    run(['ffmpeg', '-y', '-loglevel', 'error', '-noautorotate', '-i', path, '-noautorotate', '-i', made, '-filter_complex',
         '[0:v]format=gbrap[a];[1:v]format=gbrap[b];[a][b]blend=all_mode=difference,split[p][q];[p]scale=ceil(iw/16):ceil(ih/16):flags=area,format=gbrap[s]',
         '-map', '[s]', '-f', 'rawvideo', raws[0], '-map', '[q]', '-f', 'rawvideo', raws[1]])
    worst = []
    for raw in raws:
        with open(raw, 'rb') as f:
            worst.append(max(f.read()))
    return tuple(worst)


def lighter(path, folder, failed=None):
    """A lighter copy of a large PNG, its path in folder, or None where there is none worth it: drawn with 256 colours of its
    own where no spot of it can be told from the picture (a plain screenshot halves), else the very same points packed
    better (a tenth to a third). A photo, a soft shadow over nothing and an animation stay as they are. The picture itself is
    never touched. One that could not be made is named in failed."""
    if not path.lower().endswith('.png') or os.path.getsize(path) < LIGHT_FROM:
        return None
    with open(path, 'rb') as f:
        whole = png_chunks(f.read())
    if not whole or whole[0][1][16] != 8 or any(k == b'acTL' for k, _ in whole):      # 16 bits a colour would lose half of them
        return None
    out = os.path.join(folder, sha1(path) + '.png')
    if os.path.exists(out):
        return out
    ways = [(['-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none'], LIGHT_PATCH, LIGHT_POINT, 0.8),
            (['-pix_fmt', 'rgb24', '-pred', 'none'], 0, 0, 0.9)]
    with tempfile.TemporaryDirectory(prefix='supersteward-light-') as tmp:
        made = os.path.join(tmp, 'light.png')
        for draw, patch, point, worth in ways:
            try:
                run(['ffmpeg', '-y', '-loglevel', 'error', '-noautorotate', '-i', path, *draw, '-frames:v', '1', '-compression_level', '9', made])
                off = off_by(path, made, tmp)
            except (RuntimeError, OSError) as e:
                if failed is not None:
                    failed.append((path, str(e)))
                return None                   # the picture itself goes up, and the build says so
            if off[0] > patch or off[1] > point:
                continue
            with open(made, 'rb') as f:
                own = png_chunks(f.read())
            data = b'\x89PNG\r\n\x1a\n' + own[0][1] + b''.join(c for k, c in whole if k in PNG_KEEPS) + b''.join(c for k, c in own[1:] if k not in PNG_KEEPS)
            if len(data) <= os.path.getsize(path) * worth:
                os.makedirs(folder, exist_ok=True)
                write_bytes(out, data)
                return out
    return None


def round_title_html(title):
    """The round's title for the header: escaped, in one font and one weight (the owner, round 7: a number set apart in
    another weight looked like another font and sat off the line), its number held to the word before it by a no-break
    space, so a long title wraps without leaving it alone."""
    return re.sub(r'\s+(\d+)$', '\u00a0\\1', esc(title))


def build(d, quiet=False, secrets=None, into=None, at=None):
    """Checks the round and builds the page into out/: index.html, progress.json and the publish plan. Before writing them it
    builds the page a second time from scratch (fresh_build) and compares the two byte for byte; a difference stops the
    build, and nothing reads as ready to publish. into and at are that second build's: it writes into its own folder, reads
    the first build's clock and leaves the Supersteward folder as it is."""
    d = os.path.abspath(d)
    if not os.path.isdir(d):
        die(f'{d} is not a folder; start one with: supersteward.py init {d}')
    need_tools('ffmpeg', 'ffprobe')
    seen = folder_print(d) if into is None else None    # the folder as the first build starts to read it
    p = Problems()
    cfg = load_config(d, p)
    rnd = load_round(d, cfg, p)
    lint_round(cfg, rnd, p)
    costs = load_costs(d, p)
    work = load_work(d, p)
    lint_work(work, p, rnd['cards'])
    known = {x.get('id'): x for x in work.get('items') or [] if isinstance(x, dict)}
    held = {str(r.get('round')) for r in [r for r in costs.get('rounds') or [] if isinstance(r, dict)][-ROUNDS_MAX:]}
    for c in rnd['cards']:
        if c.get('work') and c['work'] not in known:
            p.error(f'card "{c["id"]}": work "{c["work"]}" is not in work.json')
        if c.get('aboutRound') and c['aboutRound'] not in held:
            p.error(f'card "{c["id"]}": "aboutRound" "{c["aboutRound"]}" is not a round Work shows (the latest {ROUNDS_MAX} in costs.json)')
    shows = {x['id']: m for x in keep_work([x for x in work.get('items') or [] if isinstance(x, dict) and x.get('id')])
             for m in [work_media(d, x, cfg, p)] if m}
    p.stop_if_any()
    read_saved(os.path.join(d, 'rounds', f'{rnd["id"]}-answered.json'))     # damaged: stop before anything is written
    if into is None:                 # the record is brought up to date once, before both builds read it
        started = cost_auto_start(d, rnd, costs)
        if started:
            print(started)
        cost_auto_transcripts(d, costs)
        seen = (seen, folder_print(d))   # and once its own writes are done
        q = Problems()               # read again as saved, the way the second build reads it (said once, above)
        costs = load_costs(d, q)
        q.warnings = []
        q.stop_if_any()
    # The one clock both builds read: the progress record's seq and time and the plan's time come from it.
    at = at or dt.datetime.now().astimezone()

    # What the artifact must hold, checked against its 512-file cap before anything is written.
    own = [o for c in rnd['cards'] for o in c['options']] + [m for s in shows.values() for m in s.values()]
    refs = {}
    back = sent_back(d, rnd, costs, cfg, ARTIFACT_MAX_FILES - 1 - len({o[k] for o in own for k in ('src', 'poster') if o.get(k)}))
    own += [m for x in back.values() for m in x['options'].values()]
    for o in own:
        for key in ('src', 'poster'):
            if o.get(key):
                refs[o[key]] = os.path.join(d, o[key])
    artifact_files = len(refs) + 1
    if artifact_files > ARTIFACT_MAX_FILES:
        die(f'the page needs {artifact_files} files and an artifact holds at most {ARTIFACT_MAX_FILES}; show fewer options, or before and after on fewer pieces of work', 1)

    def piece(name):
        with open(os.path.join(TEMPLATE, name), encoding='utf-8') as f:
            return f.read()
    progress = progress_data(d, cfg, rnd, costs, work, {c['id'] for c in rnd['cards']}, {c['id']: c['sig'] for c in rnd['cards']}, shows, at)
    # Code links open on the repository's host: at the card's ref, else its piece of work's branch, else the
    # repository's branch; a branch the remote doesn't have yet is marked as only on this computer.
    root = git(['rev-parse', '--show-toplevel'], d)
    repo = repo_web(root, cfg)
    base_ref = (repo or {}).get('branch') or (default_base(root) if root else 'main')
    cards, link_cache, said = [], {}, card_history(d, rnd['id'], costs)
    for c in rnd['cards']:
        wg = (known.get(c.get('work')) or {}).get('git') or {}
        merged = bool(wg.get('merged')) or ((wg.get('pr') or {}).get('state') == 'MERGED')
        ref = c.get('ref') or ((wg.get('base') or base_ref) if merged else wg.get('branch')) or base_ref
        pushed = (True if merged else bool(wg.get('pushed'))) if wg.get('branch') and not c.get('ref') else None
        cards.append({**{k: v for k, v in c.items() if k != 'ref'}, **({'earlier': said[c['id']]} if said.get(c['id']) and c.get('mode', 'one') != 'none' else {}),
                      **({'was': back[c['id']]} if c['id'] in back else {}),
                      'code': [resolve_code(e, root, repo, e.get('ref') or ref, None if e.get('ref') else pushed, link_cache) for e in c.get('code') or []]})
    data = {'round': {'id': rnd['id'], 'title': rnd['title']}, 'agent': cfg['agent'], 'cards': cards, 'progress': progress}
    check_leaks(d, {**data, 'title': cfg['title'], 'subtitle': rnd['subtitle'], 'update': rnd.get('update'), 'links': cfg['links']}, cfg, p,
                secret_values(secrets) if secrets else None)
    refuse_not_finite(data, 'the page data', p)
    pane = pane_record(d, rnd, rnd['cards'], progress, at)
    check_leaks(d, pane, cfg, p, secret_values(secrets) if secrets else None)
    p.stop_if_any()
    data_json = json.dumps(data, ensure_ascii=False).replace('<', '\\u003c')
    links = ''.join(f'<a href="{esc(l["url"])}" target="_blank" rel="noopener">{esc(l["label"])}{icon("out")}</a>' for l in cfg['links'])
    # The round's update takes the subtitle's place: where things stand reads before any card.
    waiting = sum(1 for c in rnd['cards'] if c['mode'] != 'none')
    subtitle = update_html(rnd['update'], waiting) if rnd.get('update') else f'<p class="sub">{esc(rnd["subtitle"])}</p>' if rnd['subtitle'] else ''
    fills = {
        'lang': esc(cfg['lang']), 'title': esc(cfg['title']), 'heading': esc(cfg['title']), 'search': esc(search_text(cfg).strip()),
        'subtitle': subtitle, 'round_title': round_title_html(rnd['title']), 'links': f'<nav class="links" aria-label="Links">{links}</nav>' if links else '',
        # The page ships without its notes to the reader and the space around them (the template keeps both).
        'n_waiting': str(waiting or ''), 'css': re.sub(r'/\*.*?\*/\s*', '', piece('page.css'), flags=re.S), 'data': data_json,
        'js': tighten(piece('page.js')), 'sprite': sprite(),
        # A tab's icon, twice: an outline, and the solid one that takes its place while its tab shows.
        **{f'tab_{t}': icon(k + '-o', 'off') + icon(k, 'on') for t, k in (('review', 'inbox'), ('work', 'layers'))},
        **{f'icon_{k}': icon(k) for k in ('send', 'x', 'prev', 'chev', 'stepback', 'stepon', 'down', 'play', 'check', 'note', 'pen', 'undo', 'sun', 'moon')},
    }
    page = re.sub(r'\{\{(\w+)\}\}', lambda m: fills[m.group(1)], piece('page.html'))

    # What changed since the last publish, and what the artifact holds that the page no longer uses.
    state = read_published(d)
    new_artifact = not state.get('slug')
    if new_artifact:                  # nothing is known to be there yet: send everything, remove nothing
        changed, remove, existing = dict(refs), [], set()
    else:
        changed = {k: v for k, v in refs.items() if state['files'].get(k) != sha1(v)}
        remove = sorted(k for k in state['files'] if k not in refs and k != 'index.html')
        existing = set(state['files']) | {'index.html'}
    # Removing last keeps the old page whole until the new one is up, unless the files added first would take the
    # artifact past its cap on the way: then the old files go first, in a call of their own.
    peak = len(existing | set(refs) | {'index.html'})
    remove_first = bool(remove) and peak > ARTIFACT_MAX_FILES
    out_dir = os.path.join(d, 'out')
    index = os.path.join(out_dir, 'index.html')
    page_entry, page_bytes = {'as': 'index.html', 'path': index}, len(page.encode('utf-8'))
    batches, cur, cur_bytes = [], [], 0
    # What goes up is the lighter copy of a picture where there is one; every record still names the picture itself. The
    # second build makes its own, apart, and names the same file.
    light_dir, spare = os.path.join(out_dir, 'light'), tempfile.mkdtemp(prefix='supersteward-light-') if into is not None else None
    heavy = []
    light = {k: lighter(v, spare or light_dir, heavy) for k, v in changed.items()}
    goes = {k: light[k] or v for k, v in changed.items()}
    weigh = {k: os.path.getsize(v) for k, v in goes.items()}
    if spare:
        shutil.rmtree(spare, ignore_errors=True)
        goes = {k: os.path.join(light_dir, os.path.basename(v)) if light[k] else v for k, v in goes.items()}
    if new_artifact:                     # a new artifact needs index.html in its first call
        cur, cur_bytes = [page_entry], page_bytes
    for k, v in sorted(changed.items()):
        size = weigh[k]
        if cur and (len(cur) >= CALL_MAX_FILES or cur_bytes + size > CALL_MAX_BYTES):
            batches.append(cur)
            cur, cur_bytes = [], 0
        cur.append({'as': k, 'path': goes[k]})
        cur_bytes += size
    if new_artifact:
        batches.append(cur)
    elif cur and len(cur) < CALL_MAX_FILES and cur_bytes + page_bytes <= CALL_MAX_BYTES:
        cur.append(page_entry)            # otherwise the page goes up last, once its media is there
        batches.append(cur)
    else:
        if cur:
            batches.append(cur)
        batches.append([page_entry])
    calls = [{'files': b, 'remove': remove if (i == len(batches) - 1 and not remove_first) else []} for i, b in enumerate(batches)]
    if remove_first:
        calls.insert(0, {'files': [], 'remove': remove})
    plan = {'built': at.isoformat(timespec='minutes'), 'round': rnd['id'], 'title': rnd['title'], 'slug': state.get('slug'), 'url': state.get('url'),
            'newArtifact': new_artifact, 'calls': calls, 'keep': sorted(list(refs) + ['index.html']),
            'sigs': {c['id']: c['sig'] for c in rnd['cards']}, 'cards': {c['id']: card_snapshot(c) for c in rnd['cards']},
            'shown': {m['src']: m for s in shows.values() for m in s.values()},
            'artifactFiles': artifact_files, 'peakFiles': len(existing | set(refs) | {'index.html'}) if not remove_first else max(len(existing), artifact_files)}
    outputs = {'index.html': page.encode('utf-8'), 'progress.json': json_text(progress).encode('utf-8'),
               'pane.json': json_text(pane).encode('utf-8'), 'publish.json': json_text(plan).encode('utf-8')}
    if into is not None:
        for name, data in outputs.items():
            write_bytes(os.path.join(into, name), data)
        return plan
    took = fresh_build(d, at, secrets, outputs, seen)
    os.makedirs(out_dir, exist_ok=True)
    for name, data in outputs.items():       # the plan last: what it names is there before it says ready
        write_bytes(os.path.join(out_dir, name), data)
    for f in glob.glob(os.path.join(glob.escape(light_dir), '*.png')):      # an earlier build's copies, no longer sent
        if f not in goes.values():
            os.remove(f)
    if quiet:
        return plan
    send, spared = sum(weigh.values()), sum(os.path.getsize(v) for v in changed.values()) - sum(weigh.values())
    films = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'video')
    stills = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'image')
    texts = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'text')
    n_rounds, n_work, n_next = len(costs.get('rounds') or []), len(work.get('items') or []), len(up_next(work.get('items') or []))
    n_work -= n_next
    n_code = sum(len(c.get('code') or []) for c in rnd['cards'])
    print(f'Built {show(index)} ({os.path.getsize(index) // 1024} KB): {rnd["title"]}, {len(rnd["cards"])} cards '
          f'({films} film{"s" if films != 1 else ""}, {stills} still{"s" if stills != 1 else ""}, '
          + (f'{texts} wording{"s" if texts != 1 else ""}, ' if texts else '') + f'{n_code} code link{"s" if n_code != 1 else ""}), '
          f'{n_work} piece{"s" if n_work != 1 else ""} of work, ' + (f'{n_next} up next, ' if n_next else '') + f'{n_rounds} round{"s" if n_rounds != 1 else ""} of time and cost')
    print(f'Media: {len(refs)} files, {len(changed)} to send ({send / 1e6:.1f} MB{f", {spared / 1e6:.1f} MB lighter with nothing to see" if spared >= 5e4 else ""}), {len(remove)} to remove. '
          f'The artifact will hold {artifact_files} of {ARTIFACT_MAX_FILES} files.')
    for path, why in heavy:
        print(f'note: {show(path)} goes up as it is: no lighter copy could be made ({why})')
    if artifact_files > 400:
        print(f'warning: {artifact_files} files is close to the {ARTIFACT_MAX_FILES}-file cap')
    if remove_first:
        print('note: the old files are removed in a first call of their own, so the artifact never passes its cap')
    print(f'Built twice from scratch: the same ({len(outputs)} files compared byte for byte; the second build took {took:.1f} s).')
    print(f'Publish: {len(calls)} call{"s" if len(calls) != 1 else ""} with publish_files, in order'
          + (' (a new artifact: the first call creates it)' if new_artifact else '') + f'; see {show(os.path.join(out_dir, "publish.json"))}')
    return plan


POSTER_FILE = re.compile(r'\.poster(-\d+)?\.jpg$')


def folder_print(d):
    """What the builds read, as it stands: every file in the folder and its subfolders (out/ but for progress.json, and
    a writer's half-written .tmp, left out) with its size, last write and inode. Stat alone: cheap however large the films."""
    got = {}
    for root, dirs, files in os.walk(d):
        rel_root = os.path.relpath(root, d)
        dirs[:] = [x for x in dirs if x != '.git' and not (rel_root == '.' and x == 'out')]
        for name in files:
            if name.endswith('.tmp'):
                continue
            path = os.path.join(root, name)
            try:
                st = os.stat(path)
            except OSError:
                continue
            got[os.path.normpath(os.path.join(rel_root, name))] = (st.st_size, st.st_mtime_ns, st.st_ino)
    try:
        st = os.stat(os.path.join(d, 'out', 'progress.json'))
        got[os.path.join('out', 'progress.json')] = (st.st_size, st.st_mtime_ns, st.st_ino)
    except OSError:
        pass
    return got


def folder_moved(d, seen):
    """The files that changed in the folder since the first build began to read it (seen: folder_print then, and again
    once its own writes were done), other than what the first build wrote itself: costs.json and film posters before
    its writes were done."""
    if not seen:
        return []
    start, own, now = *seen, folder_print(d)
    moved = {k for k in set(start) | set(now) if start.get(k) != now.get(k) and k != 'costs.json' and not POSTER_FILE.search(k)}
    moved |= {k for k in set(own) | set(now) if own.get(k) != now.get(k)}
    return sorted(moved)


def fresh_build(d, at, secrets, outputs, seen=None):
    """Builds the page a second time from scratch: a new Python process (its own hash order, no cache or state of this
    one) reads the same folder at the same clock and writes into a temporary folder of its own. Returns the seconds it
    took when its files are byte for byte the same as outputs; else stops, naming the first file that differs, with the
    last plan (out/publish.json) taken away, so nothing reads as ready to publish. A second build that can't run stops too.
    When the folder changed while it was building (seen, from build: a helper's work update, a sync), the two builds read
    different folders: the stop says so and to build again, instead of blaming the build."""
    def stop(msg, code):
        moved = folder_moved(d, seen)
        if moved:
            names = ', '.join(moved[:5]) + (f' and {len(moved) - 5} more' if len(moved) > 5 else '')
            msg = (f'the folder changed while it was building ({names}), so the two builds read different folders: '
                   f'build again once nothing else is writing to it.')
            code = 1
        plan = os.path.join(d, 'out', 'publish.json')
        gone = os.path.exists(plan)
        if gone:
            os.remove(plan)
        die(msg + ' Nothing was written' + (', and the last plan (out/publish.json) was taken away' if gone else '') +
            ': the page is not ready to publish.', code)
    tmp = tempfile.mkdtemp(prefix='supersteward-fresh-')
    try:
        cmd = [sys.executable, '-I', SELF, 'build', d, '--fresh-into', tmp, '--fresh-at', at.isoformat()]
        if secrets:
            cmd += ['--secrets', secrets]
        began = dt.datetime.now()
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=FRESH_TIMEOUT)
        except subprocess.TimeoutExpired:
            stop(f'the second build, from scratch, took longer than {FRESH_TIMEOUT} s.', 2)
        except OSError as e:
            stop(f'the second build, from scratch, could not start: {e.strerror or e}.', 2)
        took = (dt.datetime.now() - began).total_seconds()
        if r.returncode:
            said = (r.stdout + r.stderr).strip().splitlines()
            stop(f'the second build, from scratch, stopped (exit {r.returncode})' + (f': {said[-1]}' if said else '') + '.', 2)
        for name, data in outputs.items():
            try:
                with open(os.path.join(tmp, name), 'rb') as f:
                    again = f.read()
            except OSError:
                again = None
            if again is None:
                stop(f'the second build, from scratch, wrote no {name}.', 2)
            if again != data:
                at_byte = next((i for i, (x, y) in enumerate(zip(data, again)) if x != y), min(len(data), len(again)))
                line = data.count(b'\n', 0, at_byte) + 1
                stop(f'the page built a second time from scratch came out different: {name} differs from line '
                     f'{line} (byte {at_byte}). A build must depend on its folder alone; build '
                     f'again, and if it differs again, say so and do not publish.', 1)
        return took
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def read_published(d):
    """What the artifact holds since the last publish: its slug and URL, its media files by sha1, the round it shows,
    each card's signature there, and each card as it showed under every signature published for this round
    (cards: {card: {signature: snapshot}}; None in a file from before 0.6), and each film or still a piece of work shows,
    as checked (shown). answered --use-drafts reads a draft against
    that copy, never round.json."""
    path = os.path.join(d, 'published.json')
    if not os.path.exists(path):
        return {'slug': None, 'url': None, 'files': {}, 'round': None, 'sigs': {}, 'cards': None, 'shown': {}}
    data = read_json(path, 'published.json')
    data = data if isinstance(data, dict) else {}
    cards = data.get('cards')
    return {'slug': data.get('slug'), 'url': data.get('url'), 'files': data.get('files') if isinstance(data.get('files'), dict) else {},
            'round': data.get('round'), 'sigs': data.get('sigs') if isinstance(data.get('sigs'), dict) else {},
            'shown': data.get('shown') if isinstance(data.get('shown'), dict) else {},
            'cards': {k: v for k, v in cards.items() if isinstance(k, str) and isinstance(v, dict)} if isinstance(cards, dict) else None}


def cmd_published(a):
    d = os.path.abspath(a.dir)
    plan = read_json(os.path.join(d, 'out', 'publish.json'), 'out/publish.json (run build first)')
    state = read_published(d)
    files = {}
    for rel in plan.get('keep') or []:
        if rel == 'index.html':
            continue
        path = os.path.join(d, rel)
        if os.path.exists(path):
            files[rel] = sha1(path)
    state['files'] = files
    first_time = bool(a.slug) and not state.get('slug')
    if a.slug:
        state['slug'] = a.slug
    if a.url:
        state['url'] = a.url
    shots = plan.get('cards') if isinstance(plan.get('cards'), dict) else {}
    cards = (state['cards'] or {}) if state.get('round') == plan.get('round') else {}      # a new round starts afresh
    for cid, shot in shots.items():
        if isinstance(shot, dict) and isinstance(shot.get('sig'), str):
            cards.setdefault(cid, {})[shot['sig']] = shot
    state['round'] = plan.get('round')
    state['sigs'] = plan.get('sigs') if isinstance(plan.get('sigs'), dict) else {}
    state['cards'] = cards
    state['shown'] = plan.get('shown') if isinstance(plan.get('shown'), dict) else {}
    state['publishedAt'] = now_iso()
    write_json(os.path.join(d, 'published.json'), state)
    print(f'Remembered {len(files)} media files' + (f' on {state["slug"]}' if state.get('slug') else '') + '.')
    if first_time:
        print('A new page saves nothing until its capabilities are declared: call declare_capabilities with '
              '{"db": {}, "comments": {}, "dictation": {}, "sample": {}} if you haven\'t, then open the page and check that an option can be picked.')
    if not a.no_cost:
        costs = cost_load(d)
        r = cost_round(costs, plan.get('round'), plan.get('title'))
        asked = asked_of(list(shots.values()))
        if r is not None and (not r.get('published') or r.get('asked') != asked):
            first = not r.get('published')
            r['published'], r['asked'] = r.get('published') or now_iso(), asked
            write_json(os.path.join(d, 'costs.json'), costs)
            if first:
                print(f'Time and cost: {plan.get("round")} published at {r["published"]}.')


class Fields(dict):
    """A JSON object read strictly: twice names the first field it held twice, else None (strict_decoder)."""
    twice = None


class BadNumber:
    """A number in JSON that no page could have written: NaN, an infinity (or one too large to be finite), or a whole
    number past those JavaScript keeps exactly. Kept as itself, so it is never read as a number."""
    def __init__(self, text):
        self.text = text


JS_SAFE = 2 ** 53 - 1              # the largest whole number a page's JSON keeps exactly
MS_MAX = 253402300799999           # the last millisecond of the year 9999: no page's clock says later


def _fields(pairs):
    out = Fields()
    for k, v in pairs:
        if k in out and out.twice is None:
            out.twice = k
        out[k] = v
    return out


def _whole(text):
    return int(text) if len(text.lstrip('-')) <= 16 and abs(int(text)) <= JS_SAFE else BadNumber(text)


def _real(text):
    v = float(text)
    return v if math.isfinite(v) else BadNumber(text)


def strict_decoder():
    """A JSON reader that takes no value on trust: a field written twice and a number no page could write are kept as
    they are, for damage() to name, never settled by keeping the last value or reading NaN as a number."""
    return json.JSONDecoder(object_pairs_hook=_fields, parse_constant=BadNumber, parse_int=_whole, parse_float=_real)


def damage(value):
    """Why a value read with strict_decoder is damaged, or '': the first field written twice, or a number no page could
    have written."""
    if isinstance(value, BadNumber):
        return 'it holds a number that no page could have written'
    if isinstance(value, dict):
        if getattr(value, 'twice', None) is not None:
            return f'its field "{one_line(value.twice)}" is written twice'
        value = value.values()
    if isinstance(value, (list, type({}.values()))):
        for v in value:
            why = damage(v)
            if why:
                return why
    return ''


def json_values(text, strict=False):
    """Every JSON value in a saved tool result: the whole text, or each value that starts a line (JSON lines, a
    pretty-printed list after a line of words, a summary line before the documents). strict: read with
    strict_decoder, so damage() can name what is wrong in each."""
    dec = strict_decoder() if strict else json.JSONDecoder()
    try:
        return [dec.decode(text)]
    except json.JSONDecodeError:
        pass
    out, pos = [], 0
    for m in re.finditer(r'(?m)^[ \t]*([\[{])', text):
        if m.start(1) < pos:
            continue
        try:
            value, end = dec.raw_decode(text, m.start(1))
        except json.JSONDecodeError:
            continue
        out.append(value)
        pos = end
    return out


def walk_dicts(value):
    if isinstance(value, dict):
        yield value
        for v in value.values():
            yield from walk_dicts(v)
    elif isinstance(value, list):
        for v in value:
            yield from walk_dicts(v)


def cmd_stale(a):
    d = os.path.abspath(a.dir)
    plan = read_json(os.path.join(d, 'out', 'publish.json'), 'out/publish.json (run build first)')
    with open(a.listing, encoding='utf-8') as f:
        text = f.read()
    paths = set()
    for value in json_values(text):
        for x in walk_dicts(value):
            v = x.get('path')
            if not (isinstance(v, str) and v.strip()):      # "path" is the listing's own key; "as" and "name" only count for file names
                v = next((x[k] for k in ('as', 'name') if isinstance(x.get(k), str) and re.search(r'\.[A-Za-z0-9]{2,5}$', x[k])), None)
            if v:
                paths.add(v.strip().lstrip('/'))
    if not paths:
        die('found no file paths in that listing; save the list_files result as it came, and try again')
    keep = set(plan.get('keep') or [])
    stale = sorted(paths - keep)
    print(json.dumps(stale, indent=1))
    print(f'{len(paths)} files on the artifact; {len(stale)} the page no longer uses. Pass them as remove.', file=sys.stderr)


# ---------------------------------------------------------------- answers
# One account of what the reviewer approved (references/answers.md). A draft (one record per card, saved as they work)
# is never an answer. A send record holds what went in each comment and is written once, before anything posts; each
# part's attempt and confirmation are records of their own, so what is confirmed only ever grows. Each card's latest
# answer comes from what replaced what (supersedes), revisions and the answer hash, never from a device's clock: a time
# is a receipt. Every reader uses the card as the reviewer saw it, the copy each answer keeps. What Claude reads is kept
# in rounds/<round>-answered.json, which only ever grows: an older copy of the db never takes a send back.

ENTRY_KINDS = ('answer', 'note', 'later', 'withdrawn')
RECORD_KINDS = ('send', 'try', 'ok', 'drop')
# The fields a v3 record of each kind holds, as the page writes them (references/answers.md): one it doesn't know makes
# the record damaged, never quietly passed over. Drafts, edits and older builds' records aren't held to these.
V3_FIELDS = {'send': {'kind', 'v', 'round', 'id', 'to', 'n', 'by', 'at', 'total', 'parts', 'entries'},
             'try': {'kind', 'v', 'round', 'send', 'part', 'by', 'at', 'state', 'code'},
             'ok': {'kind', 'v', 'round', 'send', 'part', 'by', 'at', 'thread', 'comment', 'reviewer'},
             'drop': {'kind', 'v', 'round', 'send', 'by', 'at'},
             'part': {'text', 'cards'},
             'entry': {'kind', 'rev', 'hash', 'sig', 'supersedes', 'resolves', 'state', 'card', 'markup', 'was'},
             'state': {'picks', 'verdict', 'note', 'notes', 'useNote', 'kept', 'versions'},
             'card': {'sig', 'title', 'line', 'mode', 'pick', 'work', 'options', 'choices', 'evidence', 'reversible', 'action', 'unsure'},
             'option': {'id', 'label', 'type', 'text', 'code', 'src', 'hash', 'means'},
             'choice': {'id', 'label', 'means'},
             'was': {'sub', 'kind', 'state', 'card'}}
V2_STATUS = ('pending', 'posted', 'dropped')          # send records of an earlier 0.6 build (v2): still read
R1_STATUS = ('sending', 'sent', 'cut', 'failed')      # send records of the first 0.6 build: read as an older page's sends
PART_RANK = {'unsent': 0, 'unknown': 1, 'uncertain': 2, 'dropped': 3, 'confirmed': 4}    # a later copy only moves a part up
STAMPS = re.compile(r'At [0-9]+(?:\.[0-9]+)? s of [0-9]+(?:\.[0-9]+)? s:')   # a film's moment (ASCII digits, as JavaScript's \d)
JS_SPACE = (' \t\n\r\x0b\x0c\xa0              '
            '  　﻿')       # what JavaScript's trim() removes, so both sides count the same words
LONE = re.compile('[\ud800-\udfff]')           # half a surrogate pair on its own, which JSON.stringify writes as \udxxx
KIND_WORDS = {'answer': 'an answer', 'note': 'a note and no pick', 'later': 'Decide later', '': 'nothing'}


def isint(v):
    return isinstance(v, int) and not isinstance(v, bool)


def db_docs(path):
    """Documents from a saved db_query result: its JSON lines ({id, data, version}), a list, {docs|documents|results: [...]},
    or flat documents with their fields beside the id. Gives ([(id, fields, flat, damage)], whether the file held
    anything). A flat document can't tell its own updatedAt from the db's, so it is marked: an older page's sentAt can't
    be trusted on it. damage says why the document, as the file holds it, can't be read as written (a field written
    twice, a number no page could write), or is ''."""
    try:
        with open(path, encoding='utf-8') as f:
            text = f.read()
    except (OSError, UnicodeDecodeError) as e:
        die(f'could not read {path}: {getattr(e, "strerror", None) or "it is not UTF-8 text"}. Nothing was changed.')
    found = []
    for value in json_values(text, strict=True):
        if isinstance(value, dict):
            inner = next((value[k] for k in ('docs', 'documents', 'results', 'items') if isinstance(value.get(k), list)), None)
            found.extend(inner if inner is not None else [value])
        elif isinstance(value, list):
            found.extend(value)
    docs = []
    for x in found:
        if not isinstance(x, dict) or not isinstance(x.get('id'), str):
            continue
        flat = not isinstance(x.get('data'), dict)
        data = {k: v for k, v in x.items() if k not in ('id', 'version', 'updatedAt', 'path')} if flat else x['data']
        docs.append((x['id'], data, flat, damage(x)))
    return docs, bool(text.strip())


def note_text(t):
    """A note's words as the page counts them: trimmed as JavaScript trims, and none at all when all it holds is the
    moment of a film ("At 1.2 s of 4.0 s:"), which is no note on its own."""
    if not isinstance(t, str):
        return ''
    return t.strip(JS_SPACE) if STAMPS.sub('', t).strip(JS_SPACE) else ''


def b36(n):
    out = ''
    while True:
        n, r = divmod(n, 36)
        out = '0123456789abcdefghijklmnopqrstuvwxyz'[r] + out
        if not n:
            return out


def text_hash(t):
    """The page's short name for a text: djb2 and FNV-1a over its code points, each in base 36."""
    a, b = 5381, 2166136261
    for ch in t:
        cp = ord(ch)
        a = (a * 33 + cp) & 0xFFFFFFFF
        b = ((b ^ cp) * 16777619) & 0xFFFFFFFF
    return b36(a) + '-' + b36(b)


def js_order(s):
    """JavaScript's sort order for text: by UTF-16 code units."""
    return s.encode('utf-16-be', 'surrogatepass')


def note_ok(s):
    """The reviewer said "Use my note as the answer", for the words the note holds now (useNoteFor, when it is there,
    names those words)."""
    t = note_text(s.get('note'))
    return s.get('useNote') is True and t != '' and (s.get('useNoteFor') is None or s.get('useNoteFor') == text_hash(t))


def versions_of(s):
    """The reviewer's own versions of the wordings they picked, as {'versions': {option id: their words}}, or {} when there
    are none: an answer without one reads, and hashes, exactly as it did before there were any. One they wrote and
    then didn't pick is no part of the answer."""
    picks = s.get('picks') if isinstance(s.get('picks'), list) else []
    vs = s.get('versions') if isinstance(s.get('versions'), dict) else {}
    out = {k: v.strip(JS_SPACE) for k, v in vs.items() if k in picks and isinstance(v, str) and v.strip(JS_SPACE)}
    return {'versions': out} if out else {}


def answer_of(s):
    """What an answer says, as page.js reads it too: its picks (each once, in order), None of these or Decide later, the
    note and the notes on options (a film's moment alone is no note), whether the note is the answer, their own version
    of a wording they picked, and the card it answered (its signature; empty for answers from pages that never recorded
    it)."""
    s = s if isinstance(s, dict) else {}
    picks = s.get('picks') if isinstance(s.get('picks'), list) else []
    notes = s.get('notes') if isinstance(s.get('notes'), dict) else {}
    seen = s.get('seen')
    return {'picks': sorted({x for x in picks if isinstance(x, str)}, key=js_order),
            'verdict': s['verdict'] if s.get('verdict') in ('none', 'later') else '', 'note': note_text(s.get('note')),
            'notes': {k: note_text(v) for k, v in notes.items() if isinstance(k, str) and note_text(v)}, 'useNote': note_ok(s),
            **versions_of(s),
            'sig': seen['sig'] if isinstance(seen, dict) and isinstance(seen.get('sig'), str) else ''}


def canon(v):
    """JSON as JavaScript's JSON.stringify writes it, keys in UTF-16 order and no spaces: one text for one value, so no
    two answers can be written alike."""
    if v is None or isinstance(v, bool):
        return json.dumps(v)
    if isinstance(v, str):
        return LONE.sub(lambda m: '\\u%04x' % ord(m.group()), json.dumps(v, ensure_ascii=False))
    if isinstance(v, (int, float)):
        return json.dumps(v)
    if isinstance(v, (list, tuple)):
        return '[' + ','.join(canon(x) for x in v) + ']'
    return '{' + ','.join(canon(k) + ':' + canon(v[k]) for k in sorted(v, key=js_order)) + '}'


def answer_hash(s):
    """An answer's fingerprint (page.js computes the same): what it says, with the card it answered."""
    return text_hash(canon(answer_of(s)))


def loose_hash(s):
    """The same without the card, for answers from older pages, which never recorded it."""
    return text_hash(canon({**answer_of(s), 'sig': ''}))


def state_hash(st, sig):
    """The fingerprint of an answer as a send keeps it: its state, and the card signature beside it."""
    return answer_hash({**{k: st.get(k) for k in ('picks', 'verdict', 'note', 'notes', 'useNote', 'versions')}, 'seen': {'sig': sig}})


def clean_state(st, use_note=None):
    """An answer as Claude keeps it: the picks, None of these or Decide later, and the final words only. The words a
    rewrite replaced (rawNote, tidied), dictation transcripts and a film's moment on its own are never read or kept."""
    st = st if isinstance(st, dict) else {}
    picks = st.get('picks') if isinstance(st.get('picks'), list) else []
    notes = st.get('notes') if isinstance(st.get('notes'), dict) else {}
    note = note_text(st.get('note'))
    return {'picks': list(dict.fromkeys(x for x in picks if isinstance(x, str))),
            'verdict': st['verdict'] if st.get('verdict') in ('none', 'later') else '', 'note': note,
            'notes': {k: note_text(v) for k, v in notes.items() if isinstance(k, str) and note_text(v)},
            'useNote': (st.get('useNote') is True and bool(note)) if use_note is None else bool(use_note and note),
            'kept': st.get('kept') is True, **versions_of(st)}


def whole(x):
    """Text with any half of a surrogate pair on its own (which no file or terminal can hold) as the replacement mark, all
    through a record. Its fingerprint is checked first, from the text as it came."""
    if isinstance(x, str):
        return LONE.sub('\ufffd', x)
    if isinstance(x, dict):
        return {whole(k): whole(v) for k, v in x.items()}
    return [whole(v) for v in x] if isinstance(x, list) else x


def read_state(x):
    """An answer's state as a record holds it: (the state, or None and why)."""
    if not isinstance(x, dict):
        return None, 'it has no answer in it'
    picks, notes = x.get('picks', []), x.get('notes', {})
    if not (isinstance(picks, list) and all(isinstance(v, str) for v in picks)):
        return None, 'its picks are not a list of option ids'
    if not (isinstance(notes, dict) and all(isinstance(v, str) for v in notes.values())):
        return None, 'its notes on options are not words'
    if x.get('note') is not None and not isinstance(x.get('note'), str):
        return None, 'its note is not words'
    if x.get('verdict') not in (None, '', 'none', 'later'):
        return None, 'its verdict is not None of these or Decide later'
    st = clean_state(x)
    # The page writes a version only of a wording it picks, without spaces at its ends: anything else, it didn't write.
    if 'versions' in x and x['versions'] != st.get('versions'):
        return None, 'its versions are not their words for the wordings it picks'
    return st, ''


def read_card(x, sig=None):
    """A card as an answer keeps it (its snapshot: the card as the reviewer saw it), in one shape; None when there is
    none to read. Earlier 0.6 records kept a shorter copy (no signature: the answer's is used; options by id and label)."""
    if not (isinstance(x, dict) and x.get('mode') in MODES):
        return None
    txt = lambda v: v if isinstance(v, str) else ''

    def items(v, options):
        if v is None:
            return []
        if not isinstance(v, list):
            return None
        out = []
        for o in v:
            if not (isinstance(o, dict) and isinstance(o.get('id'), str) and o['id']):
                return None
            y = {'id': o['id'], 'label': txt(o.get('label'))}
            if options and o.get('type') == 'text':
                y.update(type='text', text=txt(o.get('text')), **({'code': True} if o.get('code') is True else {}))
            elif options and o.get('type') in ('image', 'video'):
                y.update(type=o['type'], src=txt(o.get('src')), hash=txt(o.get('hash')))
            if txt(o.get('means')):
                y['means'] = o['means']
            out.append(y)
        return out
    options, choices = items(x.get('options'), True), items(x.get('choices'), False)
    if options is None or choices is None:
        return None
    ev = x.get('evidence')
    ev = ({'state': txt(ev.get('state')), 'how': txt(ev.get('how')), **({'where': ev['where']} if txt(ev.get('where')) else {})}
          if isinstance(ev, dict) else ev if isinstance(ev, str) else None)
    unsure = x.get('unsure')
    unsure = [{'words': u['words'], 'why': u['why']} for u in unsure if isinstance(u, dict) and txt(u.get('words')) and txt(u.get('why'))] if isinstance(unsure, list) else []
    return {'sig': x['sig'] if isinstance(x.get('sig'), str) else (sig or ''), 'title': txt(x.get('title')), 'line': txt(x.get('line')),
            'mode': x['mode'], 'pick': txt(x.get('pick')), 'work': txt(x.get('work')), 'options': options, 'choices': choices, 'evidence': ev,
            'reversible': txt(x.get('reversible')), **({'action': x['action']} if isinstance(x.get('action'), str) and x['action'] else {}),
            **({'unsure': unsure} if unsure else {})}


def bare_card(cid):
    """A card nothing kept a copy of, and that is no longer in round.json: its id for a title and nothing to pick."""
    return {'sig': '', 'title': cid, 'line': '', 'mode': 'one', 'pick': '', 'work': '', 'options': [], 'choices': [], 'evidence': None, 'reversible': ''}


def option_label(o):
    """An option or choice as messages name it: its label, else a wording's first line, else its id."""
    if o.get('label'):
        return o['label']
    if o.get('type') == 'text':
        line = str(o.get('text') or '').strip().split('\n')[0].strip()      # as the page splits it, and no finer
        if line:
            return line
    return o['id']


def pickable(card):
    return card['mode'] != 'none' and bool(card['options'] or card['choices'])


def pick_ids(card):
    return {x['id'] for x in (card['choices'] or card['options'])}


def valid_picks(card, st):
    ids = pick_ids(card)
    return [x for x in st['picks'] if x in ids]


def find_option(card, oid, picks=True):
    pool = ((card['choices'] or card['options']) + card['options'] + card['choices']) if picks else card['options'] + card['choices']
    return next((x for x in pool if x['id'] == oid), None)


def pick_label(card, oid):
    o = find_option(card, oid)
    return option_label(o) if o else oid


def note_label(card, oid):
    o = find_option(card, oid, picks=False)
    return option_label(o) if o else oid


def kind_of(card, st):
    """What a card's answer is, by the page's rule: an answer; a note (on a card that asks for a pick, a note alone never
    answers it, unless the reviewer said to use the note as the answer); Decide later; or nothing. A card with nothing to
    pick is answered by its notes."""
    ids = {o['id'] for o in card['options']}
    any_note = bool(st['note']) or any(k in ids for k in st['notes'])
    if not pickable(card):
        return 'answer' if any_note else ''
    if st['verdict'] == 'later':
        return 'later'
    if st['verdict'] == 'none' or valid_picks(card, st) or st['useNote']:
        return 'answer'
    return 'note' if any_note else ''


def loose_kind(st):
    """The same rule without the card, for an older page's answer to a card that is no longer in round.json."""
    if st['verdict'] == 'later':
        return 'later'
    if st['picks'] or st['verdict'] == 'none' or st['useNote']:
        return 'answer'
    return 'note' if st['note'] or st['notes'] else ''


def fit_problem(card, st):
    """Why an answer can't be an answer to this card as it was shown, or '': picks it offers, as many as it takes, no
    None of these or Decide later beside a pick, and notes only on options it has."""
    if not pickable(card):
        if st['picks']:
            return 'it picks on a card with nothing to pick'
        if st['verdict']:
            return ('it says None of these' if st['verdict'] == 'none' else 'it says Decide later') + ' on a card with nothing to pick'
    else:
        ids = pick_ids(card)
        if any(x not in ids for x in st['picks']):
            return 'it picks an option the card does not offer'
        if card['mode'] == 'one' and len(st['picks']) > 1:
            return 'it holds two picks on a card that takes one'
        if st['verdict'] and st['picks']:
            return 'it holds a pick beside ' + ('None of these' if st['verdict'] == 'none' else 'Decide later')
    ids = {o['id'] for o in card['options']}
    if any(k not in ids for k in st['notes']):
        return 'it has a note on an option the card does not have'
    wordings = {o['id'] for o in card['options'] if o.get('type') == 'text'} if not card['choices'] else set()
    for k, words in st.get('versions', {}).items():
        if k not in wordings:
            return 'it has a version of something that is not one of its wordings'
        if len(words) > TEXT_MAX:
            return f'its version of {one_line(k)} is longer than {TEXT_MAX} characters'
        if re.search('[\x00-\x08\x0b-\x1f\x7f-\x9f]', words):
            return f'its version of {one_line(k)} holds a control character'
    return ''


def kind_problem(kind, card, st, supersedes):
    """Why a record's kind contradicts what it holds, or ''. A withdrawal holds no answer (it may keep a note) and names
    the answer it takes back."""
    k = kind_of(card, st)
    if kind == 'withdrawn':
        if k not in ('', 'note'):
            return f'it says withdrawn but holds {KIND_WORDS[k]}'
        return '' if supersedes else 'it withdraws an answer but replaces none'
    return '' if kind == k else f'it says {kind} but holds {KIND_WORDS[k]}'


def loose_problem(kind, st):
    """The same, for records of the first 0.6 build, which kept no copy of the card: checked against themselves."""
    if kind == 'later':
        return '' if st['verdict'] == 'later' else 'it says later but holds no Decide later'
    if st['verdict'] == 'later':
        return f'it holds Decide later but says {kind}'
    holds = bool(st['picks']) or st['verdict'] == 'none'
    if kind == 'answer' and not (holds or st['note'] or st['notes']):
        return 'it says answer but holds nothing'
    if kind in ('note', 'withdrawn') and holds:
        return f'it holds an answer but says {kind}'
    return ''


def read_was(was):
    """The answer an entry replaced, as the entry keeps it: its send, kind, state and its own card."""
    if not isinstance(was, dict):
        return None
    return {'sub': was['sub'] if isinstance(was.get('sub'), str) and was['sub'] else None,
            'kind': was['kind'] if was.get('kind') in ENTRY_KINDS else None,
            'state': clean_state(was.get('state')), 'card': read_card(was.get('card'))}


def says(text):
    """A comment's words without their spacing, as the two sides compare them: the marks the page leaves out, the line
    breaks, and where a long answer was cut don't count."""
    t = re.sub('[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]', '', str(text))
    t = re.sub('[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]', ' ', t)
    return re.sub(r'[\s\ufeff]+|\(continued\)', '', t)


def comment_says(parts):
    """All of a send's comments as one text: each without its first line (the send it belongs to) and the line that says
    more parts follow."""
    tail = re.compile(r'\n\n\((?:Part 2 follows|Parts 2 to [0-9]+ follow) in this thread\.\)\s*\Z')
    return says(''.join(tail.sub('', p['text']).split('\n\n', 1)[-1] for p in parts))


def unsaid(cid, e, text):
    """What a send's record holds for a card that its comments don't say, or ''. Only the answer itself is looked for (the
    card, what was picked, the reviewer's words), never the wording around it, which may change between versions."""
    st, card = e['state'], e['card']
    want = [('the card', f'[{cid}]')]
    if e['kind'] != 'withdrawn':
        if st['verdict']:
            want.append(('its answer', 'None of these' if st['verdict'] == 'none' else 'Decide later'))
        want += [('the option it picks', f'“{pick_label(card, x).strip()}”') for x in st['picks']]
    if st['note']:
        want.append(('its note', st['note']))
    want += [('a note on an option', t) for t in st['notes'].values()]
    want += [('their version of a wording', t) for t in st.get('versions', {}).values()]
    return next((what for what, t in want if says(t) not in text), '')


# Marks the reviewer drew on a card's stills in the page's viewer, sent with that card's answer (and only then): at most
# 24 marks a still, each through at most 64 points.
MARK_STROKES, MARK_POINTS = 24, 64


def markup_problem(m, card):
    """Why a send entry's marks don't add up, or '': {still's option id: [mark, …]}, each mark the points it passes
    through, x then y, in whole thousandths of the picture's width and height (0 to 1000). Only on the card's stills."""
    stills = {o['id'] for o in card['options'] if o.get('type') == 'image'}
    if not (isinstance(m, dict) and m):
        return 'its marks are not marks on its stills'
    for oid, strokes in m.items():
        if oid not in stills:
            return f'it has marks on {one_line(oid)}, which is not one of its stills'
        if not (isinstance(strokes, list) and 1 <= len(strokes) <= MARK_STROKES):
            return f'its marks on {one_line(oid)} are not 1 to {MARK_STROKES} marks'
        for x in strokes:
            if not (isinstance(x, list) and 2 <= len(x) <= 2 * MARK_POINTS and len(x) % 2 == 0 and all(isint(n) and 0 <= n <= 1000 for n in x)):
                return f'a mark on {one_line(oid)} is not 1 to {MARK_POINTS} points in thousandths of the picture'
    return ''


def mark_place(x):
    """Where one mark is on its picture, in words: "at 20–60% across and 25–50% down" (a dot: "at 10% across and 70% down").
    Halves round up, as the page's words do (205 thousandths is 21%)."""
    pc = lambda n: (n + 5) // 10
    span = lambda v: f'{pc(min(v))}' + ('' if pc(min(v)) == pc(max(v)) else f'–{pc(max(v))}')
    return f'at {span(x[0::2])}% across and {span(x[1::2])}% down'


def markup_line(card, m):
    """The marks on each still, as the page's comment says them (and the digest): one line per still."""
    out = []
    for o in card['options']:
        strokes = m.get(o['id']) if isinstance(m, dict) else None
        if strokes:
            n = len(strokes)
            out.append(f'Marked on “{one_line(option_label(o))}” ({one_line(o.get("src") or o["id"])}): {n} mark{"" if n == 1 else "s"}, '
                       + '; '.join(mark_place(x) for x in strokes) + '.')
    return out


def read_entry(e, v, sub='', published=None):
    """One card's answer in a send record (v3, or an earlier 0.6 build's v2), or why it can't be used. Its fingerprint
    is worked out again from what it holds: in v3 it must be the one the record gives."""
    if not isinstance(e, dict):
        return 'it is not a record'
    kind = e.get('kind')
    if kind not in ENTRY_KINDS:
        return 'its kind is not answer, note, later or withdrawn'
    if not (isint(e.get('rev')) and e['rev'] >= 1):
        return 'its revision is not a whole number from 1'
    if not (isinstance(e.get('hash'), str) and e['hash']):
        return 'its hash is not text'
    sig = e.get('sig', '')
    if not isinstance(sig, str) or (v == 3 and not sig):
        return 'it names no card signature'
    sup, res = e.get('supersedes', []), e.get('resolves')
    if not (isinstance(sup, list) and all(isinstance(x, str) and x for x in sup)):
        return 'its supersedes is not a list of send ids'
    if res is not None and not (isinstance(res, list) and all(isinstance(x, str) and x for x in res)):
        return 'its resolves is not a list of send ids'
    if sub and sub in [*sup, *(res or [])]:
        return 'it says it replaces itself'
    st, why = read_state(e.get('state'))
    if why:
        return why
    card = read_card(e.get('card'), sig)
    if card is None:
        return 'it keeps no copy of the card'
    if v == 3 and (not isinstance(e['card'].get('sig'), str) or card['sig'] != sig):
        return "its card's signature is not the answer's"
    if v == 3 and snapshot_sig(card) != sig and read_card((published or {}).get(sig)) != card:
        return 'its copy of the card is not the card it was signed for'
    h = state_hash(e['state'], sig)
    if v == 3 and e['hash'] != h:
        return 'its hash is not the answer it holds'
    why = fit_problem(card, st) or kind_problem(kind, card, st, sup) or ('markup' in e and (
        'a withdrawal carries no marks' if kind == 'withdrawn' else markup_problem(e['markup'], card)))
    if why:
        return why
    out = {'kind': kind, 'rev': e['rev'], 'hash': h, 'sig': sig, 'supersedes': list(dict.fromkeys(sup)), 'state': whole(st), 'card': whole(card)}
    if res:
        out['resolves'] = list(dict.fromkeys(res))
    if 'markup' in e:
        out['markup'] = whole(e['markup'])
    was = read_was(e.get('was'))
    if was:
        out['was'] = whole(was)
    return out


def v3_problem(data, kind, flat=False):
    """Why a v3 record of this kind can't be what a page wrote, or '': a field its kind doesn't have (in it, its parts,
    its answers, their state, card and what they replaced; a flat copy's own fields sit beside the db's, so only what is
    inside them is held to this), or a time (at) or place among the sends (n) no page could write."""
    def unknown(x, what):
        return next((k for k in x if k not in V3_FIELDS[what]), None) if isinstance(x, dict) else None

    def in_card(c):
        if not isinstance(c, dict):
            return None
        return unknown(c, 'card') or next((k for key, what in (('options', 'option'), ('choices', 'choice'))
                                           for o in (c.get(key) if isinstance(c.get(key), list) else [])
                                           for k in [unknown(o, what)] if k), None)
    extra = None if flat else unknown(data, kind)
    if not extra and kind == 'send':
        parts = data.get('parts') if isinstance(data.get('parts'), list) else []
        entries = data.get('entries') if isinstance(data.get('entries'), dict) else {}
        extra = next((k for p in parts for k in [unknown(p, 'part')] if k), None) or next(
            (k for e in entries.values() if isinstance(e, dict)
             for k in [unknown(e, 'entry') or unknown(e.get('state'), 'state') or in_card(e.get('card'))
                       or unknown(e.get('was'), 'was') or (unknown(e['was'].get('state'), 'state') or in_card(e['was'].get('card'))
                                                           if isinstance(e.get('was'), dict) else None)] if k), None)
    if extra is not None:
        return f'it holds a field this version does not know ({one_line(extra)})'
    if 'at' in data and not (isint(data['at']) and 0 < data['at'] <= MS_MAX):
        return 'its time (at) is not a whole number of milliseconds'
    if 'n' in data and not (isint(data['n']) and data['n'] >= 1):
        return 'its place among the sends (n) is not a whole number from 1'
    return ''


def record_name(name, rid, kind):
    """What a record's name says: (send id, part, visit), or None when it is not the name of a record of that kind."""
    prefix = f'{rid}--send.'
    if not name.startswith(prefix):
        return None
    rest = name[len(prefix):]
    if kind == 'send':
        sub, i, visit = rest, None, None
    elif kind == 'drop':
        sub, _, tail = rest.partition('.')
        if tail != 'drop':
            return None
        i = visit = None
    else:
        bits = rest.split('.', 3)
        if len(bits) != 4 or bits[2] != kind or not re.fullmatch(r'[0-9]+', bits[1]) or not bits[3]:
            return None
        sub, i, visit = bits[0], int(bits[1]), bits[3]
    return (sub, i, visit) if ID.match(sub) else None


def part_map(parts, cards, total, words):
    """Which part each card's answer ends in, or why the parts don't add up: every card in exactly one part, and no part
    naming a card the record doesn't hold. words: whether each part must keep its words (the comment it posts)."""
    if not isinstance(parts, list) or len(parts) != total:
        return None, f'it says {total} part{"s" if total != 1 else ""} but holds {len(parts) if isinstance(parts, list) else "none"}'
    part_of = {}
    for i, part in enumerate(parts):
        if not isinstance(part, dict):
            return None, f'part {i + 1} is not a record'
        if not isinstance(part.get('text'), str) or (words and not part['text']):
            return None, f'part {i + 1} has no words'
        ids = part.get('cards')
        if not (isinstance(ids, list) and all(isinstance(x, str) for x in ids)):
            return None, f'part {i + 1} has no list of cards'
        for cid in ids:
            if cid in part_of:
                return None, f'card {one_line(cid)} is in two parts'
            if cid not in cards:
                return None, f'part {i + 1} names card {one_line(cid)}, which the record does not hold'
            part_of[cid] = i
    for cid in cards:
        if cid not in part_of:
            return None, f'card {one_line(cid)} is in no part'
    return part_of, ''


def read_send(data, sub, flat, v, published=None):
    """A send record (v3, or v2 from an earlier 0.6 build): (its parts and answers, or None and why)."""
    if not flat and data.get('id') != sub:
        return None, f'its id ({one_line(data.get("id")) if data.get("id") is not None else "none"}) is not the one in its name'
    total, cards = data.get('total'), data.get('entries' if v == 3 else 'cards')
    if not (isint(total) and total >= 1):
        return None, 'its total is not a whole number of parts'
    if not isinstance(cards, dict) or not cards:
        return None, 'it holds no answers'
    if not all(isinstance(cid, str) and ID.match(cid) for cid in cards):
        return None, 'a card id in it is not letters, digits, - and _'
    if 'to' in data and not short_name(data['to']):
        return None, 'where it went (to) is not a name of 1 to 40 characters'
    if v == 2:
        status, posted = data.get('status'), data.get('postedParts')
        if status not in V2_STATUS:
            return None, 'its status is not pending, posted or dropped'
        if not (isint(posted) and 0 <= posted <= total):
            return None, f'its postedParts is not between 0 and {total}'
        if status == 'posted' and posted != total:
            return None, 'it says posted, but not every part posted'
        if status == 'dropped' and posted == total:
            return None, 'it says dropped, but every part posted'
        if posted and not (isinstance(data.get('thread'), str) and data['thread']):
            return None, 'a part posted, but it names no thread'
    part_of, why = part_map(data.get('parts'), cards, total, v == 3)
    if why:
        return None, why
    entries = {}
    for cid, e in cards.items():
        x = read_entry(e, v, sub, (published or {}).get(cid))
        if isinstance(x, str):
            return None, f'card {one_line(cid)}: {x}'
        x['part'] = part_of[cid]
        entries[cid] = x
    if v == 3:
        text = comment_says(whole(data['parts']))
        for cid, x in entries.items():
            missing = unsaid(cid, x, text)
            if missing:
                return None, f'card {one_line(cid)}: its comment does not say {missing} as the record holds it'
    return {'total': total, 'parts': [list(p['cards']) for p in data['parts']], 'entries': entries,
            **({'to': data['to']} if 'to' in data else {})}, ''


def read_first_build(data, sub):
    """A send record of the first 0.6 build: a posted count, and a posted flag per card. Read only as an older page's
    send (no copy of the card, its answers by their words alone), and only when its counts agree with its status."""
    cards = data.get('cards')
    if not isinstance(cards, dict) or not all(isinstance(cid, str) and ID.match(cid) for cid in cards):
        return None, 'its cards are not a record'
    status = data.get('status')
    if status not in R1_STATUS:
        return None, 'its status is not one this version reads'
    total = data['total'] if isint(data.get('total')) and data['total'] >= 1 else 1
    count = data['posted'] if isint(data.get('posted')) else (total if status == 'sent' else 0)
    lists = [p.get('done') if isinstance(p, dict) and isinstance(p.get('done'), list) else p.get('cards') if isinstance(p, dict) else None
             for p in data['parts']] if isinstance(data.get('parts'), list) else []
    flat = [x for ids in lists if isinstance(ids, list) for x in ids]
    usable = bool(lists) and all(isinstance(ids, list) and all(isinstance(x, str) for x in ids) for ids in lists) \
        and len(flat) == len(set(flat)) == len(cards) and set(flat) == set(cards)
    flagged = {cid for cid, e in cards.items() if isinstance(e, dict) and e.get('posted') is True}
    if status == 'failed' and (count or flagged):
        return None, 'it says failed, yet marks a card posted'
    if usable:
        done = {x for i, ids in enumerate(lists) if i < count for x in ids}
    elif flagged and not count:
        return None, 'it marks a card posted, yet counts no part posted'
    else:
        done = flagged
    if status == 'sent' and done != set(cards):
        return None, 'it says sent, yet a card in it never posted'
    entries = {}
    for cid, e in cards.items():
        if not isinstance(e, dict) or e.get('kind') not in ENTRY_KINDS:
            return None, f'card {one_line(cid)}: its kind is not answer, note, later or withdrawn'
        st, why = read_state(e.get('state'))
        why = why or loose_problem(e['kind'], st)
        if why:
            return None, f'card {one_line(cid)}: {why}'
        if cid in done:
            entries[cid] = {'kind': e['kind'], 'rev': 0, 'hash': loose_hash(st), 'sig': '', 'supersedes': [], 'state': st, 'card': None,
                            'part': None, 'loose': True}
            was = read_was(e.get('was'))
            if was and was['state'] != clean_state(None):
                entries[cid]['was'] = {**was, 'sub': None}
    thread = data['thread'] if isinstance(data.get('thread'), str) and data['thread'] else None
    return {'id': sub, 'source': 'legacy', 'at': send_time(data.get('at')), 'thread': thread, 'cards': entries,
            'waiting': sorted(set(cards) - done)}, ''


def mark_problem(kind, data, rid, sub, i, visit, flat=False):
    """Why an attempt, a confirmation or a drop doesn't add up, or ''."""
    if data.get('v') != 3:
        return 'it is not a record this version reads (v3)'
    why = v3_problem(data, kind, flat)
    if why:
        return why
    if data.get('round') != rid:
        return 'it names no round'
    if data.get('send') != sub:
        return 'its send is not the one in its name'
    if kind in ('try', 'ok'):
        if not (isint(data.get('part')) and data['part'] == i):
            return 'its part is not the one in its name'
        if data.get('by') != visit:
            return 'its visit is not the one in its name'
    if kind == 'try' and data.get('state') not in ('out', 'failed'):
        return 'its state is not out or failed'
    if kind == 'ok':
        thread, comment, reviewer = data.get('thread'), data.get('comment'), data.get('reviewer')
        if not send_time(data.get('at')):
            return 'it does not say when'
        if thread is not None and not (isinstance(thread, str) and thread):
            return 'its thread is not a thread id'
        if comment is not None and not (isinstance(comment, str) and comment):
            return 'its comment is not a comment id'
        if reviewer not in (None, True, False):
            return 'its reviewer mark is not true or false'
        if reviewer is True and (thread is not None or comment is not None):
            return "it is the reviewer's confirmation, yet names a thread or a comment"
        if reviewer is not True and thread is None:
            return 'it names no thread, and is not the reviewer\'s own'
    return ''


def read_records(docs, rid, cards=(), published=None):
    """This round's records in a copy of the db, each checked: the drafts by card; each send, with what its attempts,
    confirmations and drops say of every part; older pages' sends; and every record that doesn't add up, with why. The
    page's lease, and records of a kind this version doesn't know, are left alone. A record that is damaged (a field
    written twice, a number no page could write: db_docs), or whose id the copy holds with two different bodies, is
    never read for any of its values; a damaged save of a draft keeps that draft from the chat (damaged)."""
    out = {'drafts': {}, 'edits': {}, 'words': {}, 'sends': {}, 'older': {}, 'rejected': [], 'mine': 0, 'damaged': set()}
    sends, known, marks = {}, set(), {'try': {}, 'ok': {}, 'drop': {}}
    bodies, done = {}, set()
    for name, data, flat, *_ in docs:
        bodies.setdefault(name, set()).add(json.dumps([data, flat], sort_keys=True, default=lambda v: f'\0{v.text}'))
    for name, data, flat, *bad in docs:
        kind = data.get('kind')
        # Whose record it is: the round it says, with that round's exact name before its own. A round's id may hold "--",
        # so "r--4--x" is r's card "4--x" or r--4's card "x": the record says which, else only a card r has counts.
        dround = data.get('round') if isinstance(data.get('round'), str) else None
        named = name.startswith(rid + '--')
        rest = name[len(rid) + 2:] if named else ''
        if not named and dround != rid or named and dround not in (None, rid) and name.startswith(dround + '--'):
            continue                                   # another round's
        if named and dround is None and '--' in rest.split('.')[0].replace('--send', '') and rest not in cards and not rest.startswith(('send.', 'lease.')):
            continue                                   # a longer round id's, as far as anyone can tell
        out['mine'] += 1
        reads = kind in ('edit', 'words', *RECORD_KINDS) or kind is None and ('picks' in data or 'note' in data or 'notes' in data)
        if reads and not name.endswith('--lease.send'):
            if name in done:
                continue                               # the same record twice in the copy is one record
            done.add(name)
            why = (bad[0] if bad else '') or (len(bodies[name]) > 1 and 'the copy holds two different records under this id')
            if why:
                out['rejected'].append((name, why))
                if kind == 'edit' and name.startswith(f'{rid}--edit.'):
                    out['damaged'].add(name[len(rid) + 7:].split('.')[0])
                elif kind == 'words' and name.startswith(f'{rid}--words.'):
                    out['damaged'].add(name[len(rid) + 8:].split('.')[0])
                continue
        if kind == 'edit':
            edit = read_edit(name, data, rid)
            if edit:
                out['edits'].setdefault(edit[0], []).append(edit[1])
            continue
        if kind == 'words':
            save = read_edit(name, data, rid, 'words')
            if save:
                out['words'].setdefault(save[0], []).append({**save[1], 'state': data['state'] if isinstance(data.get('state'), dict) else {}})
            continue
        if name.endswith('--lease.send') or kind == 'lease' or (kind is not None and kind not in RECORD_KINDS):
            continue                                   # the page's lease while it posts, or a kind this version doesn't know
        if kind is None:
            if not ('picks' in data or 'note' in data or 'notes' in data):
                continue
            if not named or dround not in (None, rid):
                out['rejected'].append((name, f'its name is not for round {one_line(dround)}, which it says it is for'))
            elif data.get('card') not in (None, rest) or data.get('v') == 3 and (dround is None or data.get('card') is None):
                out['rejected'].append((name, 'it does not name the round and the card its own name does'))
            elif ID.match(rest):
                out['drafts'][rest] = (name, data, flat)
            continue
        got = record_name(name, rid, kind)
        if not named or dround not in (None, rid):
            out['rejected'].append((name, f'its name is not for round {one_line(dround)}, which it says it is for'))
            if got and kind == 'send':
                known.add(got[0])
            continue
        if got is None:
            out['rejected'].append((name, f'its name is not that of a {kind} record'))
            continue
        if kind == 'send':
            sends[got[0]] = (name, data, flat)
        else:
            marks[kind].setdefault(got[0], []).append((name, data) + got[1:] + (flat,))
    v3, v2 = {}, {}
    for sub, (name, data, flat) in sorted(sends.items()):
        v = data.get('v')
        if v == 3 and data.get('round') != rid:
            out['rejected'].append((name, 'it names no round'))
        elif v == 3 and v3_problem(data, 'send', flat):
            out['rejected'].append((name, v3_problem(data, 'send', flat)))
        elif v in (2, 3):
            got, why = read_send(data, sub, flat, v, published)
            if why:
                out['rejected'].append((name, why))
            elif v == 3:
                v3[sub] = (name, data, got)
            else:
                v2[sub] = (name, data, got)
        elif v is None:
            got, why = read_first_build(data, sub)
            if why:
                out['rejected'].append((name, why))
            else:
                out['older'][sub] = got
        else:
            out['rejected'].append((name, f'it is a send record of a version this one does not read (v{one_line(v)})'))
    valid = {'try': {}, 'ok': {}, 'drop': {}}
    for kind in ('try', 'ok', 'drop'):
        for sub, items in sorted(marks[kind].items()):
            for name, data, i, visit, flat in sorted(items, key=lambda x: x[0]):
                why = mark_problem(kind, data, rid, sub, i, visit, flat)
                if not why and sub not in sends and sub not in known:
                    why = "its send record isn't in this copy of the records, so it says nothing"
                elif not why and sub not in v3 and sub not in v2:
                    continue                           # its send doesn't add up (said above)
                elif not why and i is not None and i >= (v3.get(sub) or v2[sub])[2]['total']:
                    why = f'it is for part {i + 1}, which its send does not have'
                if why:
                    out['rejected'].append((name, why))
                else:
                    valid[kind].setdefault(sub, []).append((name, data, i))
    # A send of the round 2 page kept its own count. One it left unfinished stays unknown until the reviewer says, on
    # today's page, that a part is there, or drops the rest.
    for sub, (name, data, got) in v2.items():
        posted, there = data['postedParts'], {i for _, _, i in valid['ok'].get(sub, [])}
        dropped = data['status'] == 'dropped' or bool(valid['drop'].get(sub))
        states = ['confirmed' if i < posted or i in there else 'dropped' if dropped else 'unknown' for i in range(got['total'])]
        out['sends'][sub] = {'id': sub, 'source': 'page', 'at': send_time(data.get('at')), 'thread': data['thread'] if posted else None,
                             'threads': [data['thread']] if posted else [], 'total': got['total'], 'started': True,
                             'parts': [{'cards': ids, 'state': states[i]} for i, ids in enumerate(got['parts'])],
                             'cards': {cid: e for cid, e in got['entries'].items() if states[e['part']] == 'confirmed'}}
    for sub, (name, data, got) in v3.items():
        n = got['total']
        confirmed, out_, threads = [False] * n, [False] * n, [[] for _ in range(n)]
        for mark, d, i in valid['ok'].get(sub, []):
            confirmed[i] = True
            if d.get('thread'):
                threads[i].append((mark, d['thread']))
        for mark, d, i in valid['try'].get(sub, []):
            out_[i] = out_[i] or d['state'] == 'out'
        dropped = bool(valid['drop'].get(sub))
        part_thread = [min(t)[1] if t else None for t in threads]      # the confirmation whose name sorts first
        went = [min((send_time(d.get('at')) for _, d, j in valid['ok'].get(sub, []) if j == i and send_time(d.get('at'))), default=0) for i in range(n)]
        out['sends'][sub] = {
            'id': sub, 'source': 'page', 'at': send_time(data.get('at')), **({'to': got['to']} if got.get('to') else {}),
            'thread': next((part_thread[i] for i in range(n) if part_thread[i]), None),
            'threads': sorted({t for ts in threads for _, t in ts}), 'total': n,
            'started': any(confirmed) or any(out_) or dropped,
            'parts': [{'cards': ids, 'state': 'confirmed' if confirmed[i] else 'dropped' if dropped else 'uncertain' if out_[i] else 'unsent',
                       **({'at': went[i]} if went[i] else {})}
                      for i, ids in enumerate(got['parts'])],
            'cards': {cid: e for cid, e in got['entries'].items() if confirmed[e['part']]}}
    return out


def saves_of(doc):
    w = doc.get('writes')
    return {k: n for k, n in w.items() if isinstance(k, str) and isint(n)} if isinstance(w, dict) else {}


def read_edit(name, data, rid, kind='edit'):
    """One save of a draft, as the page records it beside the draft (written once, before the draft is): (card, {by, n,
    writes}), or None. The page joins into a draft every save it doesn't hold; until it has, the draft isn't the whole
    of what the reviewer said."""
    cid, by, n, writes = data.get('card'), data.get('by'), data.get('n'), saves_of(data)
    if data.get('v') != 3 or data.get('round') != rid or not (isinstance(cid, str) and isinstance(by, str) and isint(n) and writes.get(by) == n) \
            or name != f'{rid}--{kind}.{cid}.{by}.{n}':
        return None
    return cid, {'by': by, 'n': n, 'writes': writes}


def missing_saves(doc, edits):
    """The saves a card's draft doesn't hold, leaving out those a later save already took in."""
    holds = lambda w, e: w.get(e['by'], 0) >= e['n']
    mine = saves_of(doc or {})
    return [e for e in edits if not holds(mine, e) and not any(x is not e and holds(x['writes'], e) for x in edits)]


def dropped_words(doc, words, card=None):
    """Whether an older page saved this draft without the reviewer's own versions, which the newest of the card's words
    records still hold: that page never showed them, so they weren't taken back. (One on a wording picked there since is no
    loss: its own words are what they saw.) Nor did it keep a choice between two answers that differ only there. The page
    puts them back when it is next opened; until then the draft isn't the whole of what they said. `card`: the card as
    published, when known: one with no wordings to pick any more has no versions."""
    if doc.get('versioned') is True or card and (card.get('choices') or not any(o.get('type') == 'text' for o in card.get('options') or [])):
        return False
    told = lambda g: {k for k, t in g['versions'].items() if isinstance(t, str) and t.strip()} if isinstance(g, dict) and isinstance(g.get('versions'), dict) else set()
    picks = lambda g: {k for k in g['picks'] if isinstance(k, str)} if isinstance(g, dict) and isinstance(g.get('picks'), list) else set()
    for e in words:
        st = e['state']
        if any(x is not e and x['writes'].get(e['by'], 0) >= e['n'] for x in words):
            continue                                   # a later save took it in
        if (picks(doc) & (picks(st) | picks(st.get('cleared'))) & told(st)) - told(doc):
            return True
        cf = st.get('conflict') if isinstance(st.get('conflict'), dict) else {}
        groups = [g for g in [cf.get('picks'), *(cf['also'] if isinstance(cf.get('also'), list) else [])] if isinstance(g, dict)]
        if groups and any(told(g) for g in [st, *groups]):
            return True
    return False


def legacy_sent(doc, flat):
    """What an older page sent for a card, as its draft records it: (time, state, rev, hash); 'unsure' when the record
    can't show what went; or None. A 0.5 draft saved at or before its sentAt went in that send as it is; one saved later,
    or without a save time, or read from a flat copy, can't show it. A newer draft keeps that evidence in legacySent when
    the page first rewrites it, with no state where it was unknown."""
    if doc.get('v') in (2, 3):
        ls = doc.get('legacySent')
        if not (isinstance(ls, dict) and send_time(ls.get('at'))):
            return None
        if not isinstance(ls.get('state'), dict):
            return 'unsure'
        return send_time(ls['at']), clean_state(ls['state']), ls['rev'] if isint(ls.get('rev')) else 0, loose_hash(ls['state'])
    sent = send_time(doc.get('sentAt'))
    if not sent:
        return None
    up = doc.get('updatedAt')
    if flat or not (isinstance(up, (int, float)) and not isinstance(up, bool) and math.isfinite(up) and 0 < up <= sent):
        return 'unsure'
    return sent, clean_state(doc, note_ok(doc)), doc['rev'] if isint(doc.get('rev')) else 0, loose_hash(doc)


def stamp(ms):
    try:
        return dt.datetime.fromtimestamp(float(ms) / 1000).astimezone().isoformat(timespec='minutes') if ms else None
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def visible(t):
    """Text with control characters shown as escapes, never sent to the terminal (a joiner inside an emoji stays)."""
    return ''.join(ch if ch == '‍' or unicodedata.category(ch) not in ('Cc', 'Cf', 'Cs') else f'\\u{ord(ch):04x}' for ch in t)


def short_name(x):
    """A name the page shows and a send record may carry (`to`, where the send went): 1 to 40 characters, no control
    characters, byte order marks or < > & ", no spaces at either end, counted in characters (code points); page.js's
    shortName holds it to the same rule."""
    return isinstance(x, str) and 1 <= len(x) <= 40 and x.strip() == x and not re.search('[\x00-\x1f\x7f-\x9f\ufeff<>&"]', x)


def one_line(t):
    return visible(' '.join(str(t).split()))


def quoted(t):
    """The reviewer's words as data: in quotes, every later line indented four spaces, so no line of theirs can start a
    card or a send, or read as a line supersteward.py wrote."""
    lines = str(t).splitlines() or ['']
    return '“' + '\n    '.join(visible(x) for x in lines) + '”'


def first_words(t, n=12):
    w = str(t).split()
    return ' '.join(w[:n]) + ('…' if len(w) > n else '')


def picked_words(card, st, say):
    """What was picked, by its labels, each wording they edited with their words after it: “Plain”; “Warmer”, edited:
    “…”. say: how their words are written (whole, or the first few)."""
    vs = st.get('versions', {})
    each = ['“' + one_line(pick_label(card, x)) + '”' + (', edited: ' + say(vs[x]) if x in vs else '') for x in st['picks']]
    return ('; ' if vs else ', ').join(each)


def answer_words(card, st, whole_version=False):
    """An answer in a few words, for "it was …", with the labels of the card it answered."""
    if st['verdict'] == 'none':
        return 'None of these'
    if st['verdict'] == 'later':
        return 'Decide later'
    if st['picks']:
        return 'Picked ' + picked_words(card, st, lambda t: '“' + one_line(t if whole_version else first_words(t)) + '”')
    if st['note']:
        return ('Answered in a note' if st['useNote'] else 'a note') + ': “' + one_line(first_words(st['note'])) + '”'
    if st['notes']:
        return 'notes on options'
    return 'nothing'


def full_words(card, st):
    """The same with every note, and their version of a wording whole: two answers with one pick can differ only there."""
    out = [answer_words(card, st, True)]
    if st['note'] and (st['picks'] or st['verdict'] or len(st['note'].split()) > 12):
        out.append('with the note “' + one_line(st['note']) + '”')
    out += [f'on “{one_line(note_label(card, k))}”: “{one_line(t)}”' for k, t in st['notes'].items()]
    return ', '.join(out)


def answer_lines(e, card, today=False):
    """A card's answer as the digest shows it, with the labels of the card the reviewer saw (card): what was picked,
    their words (quoted) and what it replaced. today: an older page kept no copy, so the labels are today's."""
    st, kind = e['state'], e['kind']
    mine = f'   (your pick was “{one_line(pick_label(card, e["card"]["pick"]))}”)' if e.get('card') and e['card']['pick'] else ''
    was = e.get('was') or {}
    was_words = answer_words(was.get('card') or e.get('card') or card, was['state']) if was.get('state') else 'nothing'
    it = f' (it was: {was_words})' if was_words != 'nothing' else ''
    lines = []
    if kind == 'withdrawn':
        src = was.get('sub') or (e['supersedes'][0] if e.get('supersedes') else None)
        lines.append('  Withdrawn: they cleared the answer' + (f' from send {one_line(src)}' if src else '') + it
                     + '. Treat that answer as taken back.')
        if st['note']:
            lines.append('  Note: ' + quoted(st['note']))
    elif kind == 'later':
        lines.append('  Decide later: not an answer yet; nothing to act on.'
                     + (' If their note asks something, answer what it asks in your reply and leave the decision open.' if st['note'] else ''))
        if st['note']:
            lines.append('  Also: ' + quoted(st['note']))
    elif not pickable(card) and not st['picks'] and not st['verdict']:
        if st['note']:
            lines.append('  Note: ' + quoted(st['note']))
    elif kind == 'note':
        lines.append('  Note (no pick yet): ' + quoted(st['note']) if st['note'] else '  No pick yet.')
    else:
        if st['verdict'] == 'none':
            lines.append('  None of these' + mine)
        elif st['picks']:
            lines.append('  Picked: ' + picked_words(card, st, quoted) + mine)
            if st.get('versions'):
                lines.append('  Their own wording: use exactly these words.')
        elif st['useNote']:
            lines.append('  Answered in a note: ' + quoted(st['note']))
        if st['note'] and (st['verdict'] == 'none' or st['picks']):
            lines.append('  Also: ' + quoted(st['note']))
    for oid, text in st['notes'].items():
        lines.append(f'  On “{one_line(note_label(card, oid))}”: ' + quoted(text))
    lines += ['  ' + x for x in markup_line(e.get('card') or card, e.get('markup'))]
    if st['kept']:
        lines.append('  Kept after the card changed.')
    if kind != 'withdrawn' and e.get('supersedes'):
        lines.append('  Replaces their answer from send ' + ', '.join(one_line(x) for x in e['supersedes']) + it + '.')
    if today and (st['picks'] or st['notes']):
        lines.append("  The older page kept no copy of the card: these labels are today's.")
    return lines


def part_line(i, part):
    """What a part that isn't confirmed is, in a sentence."""
    ids = part['cards']
    what = f'Part {i + 1} (' + (f'card {one_line(ids[0])}' if len(ids) == 1 else f'cards {", ".join(one_line(x) for x in ids)}' if ids
                                else 'the start of a longer answer') + ')'
    if part['state'] == 'uncertain':
        return f"{what} may be in the thread; the reviewer hasn't confirmed it, so don't act on it yet."
    if part['state'] == 'dropped':
        return f'{what} was dropped: if it is in the thread, ignore it.'
    if part['state'] == 'unknown':
        return f"{what} may be in the thread or may still come; nothing confirms it, so don't act on it yet."
    return f"{what} hasn't gone yet: it may still come."


def pending_lines(sub):
    return [part_line(i, x) for i, x in enumerate(sub.get('parts') or []) if x['state'] != 'confirmed']


def sub_status(sub):
    """A send's state in words: posted (every part confirmed), cut (some confirmed, the rest not gone yet), uncertain
    (a part may be in the thread, unconfirmed), dropped (the reviewer dropped the rest); accepted for answers taken in
    chat, which no comment carried."""
    if sub['source'] == 'chat':
        return 'accepted'
    states = [x['state'] for x in sub.get('parts') or []]
    if sub['source'] == 'legacy' or all(x == 'confirmed' for x in states):
        return 'posted'
    if 'dropped' in states:
        return 'dropped'
    return 'uncertain' if 'uncertain' in states or 'unknown' in states else 'cut'


def replaced_by(entries):
    """Which sends each answer to a card replaces (send id: ids), by the rule page.js follows too (replacedBy). An answer
    replaces the ones it names in supersedes. Where those say two different things, only the reviewer's choice settles
    it: the answer must also name every one of them in resolves, or it replaces none of them. Answers that replace each
    other in a circle replace nothing there."""
    by = {s['id']: e for s, e in entries}
    out = {}
    for s, e in entries:
        names = {x for x in e.get('supersedes') or [] if x in by and x != s['id']}
        if len({by[x]['hash'] for x in names}) > 1 and not names <= set(e.get('resolves') or []):
            names = set()
        out[s['id']] = names

    def reaches(a, b):
        seen, todo = set(), [a]
        while todo:
            x = todo.pop()
            if x == b:
                return True
            if x not in seen:
                seen.add(x)
                todo.extend(out.get(x, ()))
        return False
    return {a: {b for b in names if not reaches(b, a)} for a, names in out.items()}


def heads_of(entries):
    """A card's current answers: the entries no other entry replaces (replaced_by). Any page or chat answer replaces every
    older page's; among older pages' only, the later by (time, send id) replaces the earlier. More than one with
    different hashes is a conflict."""
    new = [(s, e) for s, e in entries if s['source'] != 'legacy']
    if not new:
        return [max(entries, key=lambda x: (x[0].get('at') or 0, x[0]['id']))] if entries else []
    gone = {x for names in replaced_by(new).values() for x in names}
    return sorted(((s, e) for s, e in new if s['id'] not in gone), key=lambda x: x[0]['id'])


def latest_of(heads):
    """The card's latest answer: one fingerprint among its heads, the highest revision (then the greatest send id); None
    when they say different things (a conflict for the reviewer)."""
    if heads and len({e['hash'] for s, e in heads}) == 1:
        return max(heads, key=lambda x: (x[1]['rev'], x[0]['id']))
    return None


def settled_of(heads, later=False):
    """{sub, part, rev, hash, and reply (its words, when recorded)} while Claude's reply to the send holding the card's
    latest answer is for exactly that answer; never for Decide later, and never while two different answers stand.
    later: for a Decide later instead, only a reply with words, which answers what its note asked and settles nothing."""
    top = latest_of(heads)
    if not top or (top[1]['kind'] == 'later') != later:
        return None
    # The same answer may stand in two sends (two tabs): a reply to either settles it.
    for s, e in [top] + [x for x in heads if x is not top]:
        r = e.get('reply')
        if isinstance(r, dict) and r.get('status') in ('replied', 'resolved') and (r.get('part'), r.get('rev'), r.get('hash')) == (e.get('part'), e['rev'], e['hash']) \
                and (r.get('text') or not later):
            return {'sub': s['id'], 'part': e.get('part'), 'rev': e['rev'], 'hash': e['hash'], **({'reply': r['text']} if r.get('text') else {})}
    return None


def read_replies(path, cards, sid):
    """Claude's replies for the page, {"<card id>": words}: plain, short, one for a card of the send they answer, and never a
    key or a home folder. Stops, changing nothing, when any of that isn't so."""
    said = read_json(path, 'the replies file')
    if not isinstance(said, dict) or not said or not all(isinstance(v, str) and v.strip() for v in said.values()):
        die('the replies file must be {"<card id>": "what you replied, in a sentence or two"}. Nothing was changed.')
    out = {}
    for cid, text in said.items():
        words = ' '.join(text.split())
        if cid not in cards:
            die(f'the replies name card "{one_line(cid)}", which send {one_line(sid)} doesn\'t hold. Nothing was changed.')
        if len(words) > REPLY_MAX:
            die(f'the reply for card "{one_line(cid)}" is {len(words)} characters; at most {REPLY_MAX}. Nothing was changed.')
        if index_safe(words) != words:
            die(f'the reply for card "{one_line(cid)}" holds something that looks like a key or a home folder. Nothing was changed.')
        out[cid] = words
    return out


def unpublished_action(card, e, shown):
    """Whether the answer's copy of the card names an action Claude never published with that card. A send's copy is the
    reviewer's evidence, never Claude's instructions: its action counts only when the card as published under the
    copy's signature (shown: the card's copies as published, by signature) has that action, or, for a signature not
    published, when it is the action in round.json."""
    copy_ = e.get('card') or {}
    act = copy_.get('action')
    if not act:
        return False
    snap = (shown or {}).get(copy_.get('sig')) if isinstance(copy_.get('sig'), str) else None
    if isinstance(snap, dict):
        return snap.get('action') != act
    return not (card and card.get('action') == act)


def sets_going(card, e, shown=None):
    """Whether this answer sets the card's action going: an answer (a pick, or a note given as the answer), not None of
    these, Decide later, a note alone or a withdrawal; on a verdict card only Approve. card is the card in round.json;
    the action is the one the reviewer saw (the answer's copy of the card), and only when Claude wrote it (shown: the
    card's copies as published)."""
    if not (card and e['kind'] == 'answer' and not e['state']['verdict'] and (e.get('card') or {}).get('action')):
        return False
    if unpublished_action(card, e, shown):
        return False
    return not card.get('approval') or e['state']['picks'] == ['approve']


def ran_of(heads):
    """{sub, part, rev, hash, ok, at, why, changed} while Claude's record of the run is for exactly the card's latest answer;
    None otherwise (Recorded, not run), and never while two different answers stand."""
    top = latest_of(heads)
    if not top:
        return None
    for s, e in [top] + [x for x in heads if x is not top and x[1]['hash'] == top[1]['hash']]:
        r = e.get('ran')
        if isinstance(r, dict) and (r.get('rev'), r.get('hash')) == (e['rev'], e['hash']):
            return {'sub': s['id'], 'part': e.get('part'), 'rev': e['rev'], 'hash': e['hash'], 'ok': r['ok'], 'at': r['at'],
                    **{k: r[k] for k in ('why', 'changed') if r.get(k)}}
    return None


def picked_item(card, oid, version=None):
    """An option as a saved answer names it: a wording with its full text, and the reviewer's version of it beside that."""
    o = find_option(card, oid)
    x = {'id': oid, 'label': option_label(o) if o else oid}
    if o and o.get('type') == 'text':
        x['text'] = o['text']
    if version:
        x['version'] = version
    return x


def saved_answer(sub, e, card, also=()):
    """A card's latest answer as Claude saves it: what was picked, with the labels (and a wording's full text) of the
    card the reviewer saw, the final words, the send it came in and that card (card: today's, where an older page kept
    no copy). also: other sends that carried the same answer."""
    st, kind = e['state'], e['kind']
    out = {'kind': kind, 'send': sub['id'], 'source': sub['source'], **({'to': sub['to']} if sub.get('to') else {}), 'thread': sub.get('thread'),
           'acceptedAt' if sub['source'] == 'chat' else 'sentAt': stamp(sub.get('at')), 'rev': e['rev'], 'hash': e['hash']}
    if e.get('part') is not None:
        out['part'] = e['part']
    out['picked'] = [] if kind == 'withdrawn' or st['verdict'] else [picked_item(card, x, st.get('versions', {}).get(x)) for x in st['picks']]
    if st['verdict'] and kind != 'withdrawn':
        out['verdict'] = st['verdict']
    if st['note']:
        out['note'] = st['note']
        if kind == 'answer' and st['useNote'] and pickable(card) and not out['picked'] and not st['verdict']:
            out['useNote'] = True                    # answered in a note: the reviewer said the note is the answer
    if st['notes']:
        out['optionNotes'] = {k: {'label': note_label(card, k), 'note': v} for k, v in st['notes'].items()}
    if e.get('markup'):
        seen = e.get('card') or card
        out['markup'] = {k: {'label': note_label(seen, k), 'src': (find_option(seen, k, False) or {}).get('src', ''), 'strokes': v}
                         for k, v in e['markup'].items()}
    if st['kept']:
        out['kept'] = True
    if kind == 'withdrawn':
        out['withdrawn'] = True
    if e.get('supersedes'):
        out['replaces'] = list(e['supersedes'])
    if e.get('resolves'):
        out['resolves'] = list(e['resolves'])
    if also:
        out['alsoIn'] = sorted(also)
    was = e.get('was') or {}
    if was.get('state'):
        out['was'] = {'send': was.get('sub') or (e['supersedes'][0] if e.get('supersedes') else None),
                      'answer': answer_words(was.get('card') or e.get('card') or card, was['state'])}
    out['card'] = e.get('card')
    return out


def content_key(x):
    """What a saved answer says, by its words alone: to tell whether a summary from an older version still sums it up."""
    x = x if isinstance(x, dict) else {}
    notes = x.get('optionNotes') if isinstance(x.get('optionNotes'), dict) else {}
    return (sorted((str(p.get('id')), str(p.get('version') or '')) for p in x.get('picked') or [] if isinstance(p, dict)),
            x.get('verdict') if x.get('verdict') in ('none', 'later') else '', note_text(x.get('note')),
            sorted((str(k), note_text(v.get('note') if isinstance(v, dict) else v)) for k, v in notes.items()),
            x.get('withdrawn') is True)


def archived_entry(e):
    """One answer as rounds/<round>-answered.json keeps it, read back in one shape (None when it is no answer)."""
    if not (isinstance(e, dict) and e.get('kind') in ENTRY_KINDS and isinstance(e.get('hash'), str) and isinstance(e.get('state'), dict)):
        return None
    strs = lambda v: [x for x in v if isinstance(x, str) and x] if isinstance(v, list) else []
    x = {'kind': e['kind'], 'rev': e['rev'] if isint(e.get('rev')) else 0, 'hash': e['hash'],
         'sig': e['sig'] if isinstance(e.get('sig'), str) else '', 'supersedes': strs(e.get('supersedes')),
         'state': clean_state(e['state']), 'card': read_card(e.get('card')), 'part': e['part'] if isint(e.get('part')) else None}
    if strs(e.get('resolves')):
        x['resolves'] = strs(e['resolves'])
    if e.get('loose') is True:
        x['loose'] = True
    r = e.get('reply')
    if isinstance(r, dict) and r.get('status') in ('replied', 'resolved'):
        x['reply'] = {'status': r['status'], 'part': r['part'] if isint(r.get('part')) else None,
                      'rev': r['rev'] if isint(r.get('rev')) else 0, 'hash': r['hash'] if isinstance(r.get('hash'), str) else '',
                      **({'text': r['text']} if isinstance(r.get('text'), str) and r['text'] else {})}
    r = e.get('ran')
    if isinstance(r, dict) and isinstance(r.get('ok'), bool) and isint(r.get('at')) and isint(r.get('rev')) and isinstance(r.get('hash'), str):
        x['ran'] = {'ok': r['ok'], 'at': r['at'], 'rev': r['rev'], 'hash': r['hash'],
                    **{k: r[k] for k in ('why', 'changed') if not r['ok'] and isinstance(r.get(k), str) and r[k]}}
    if x['card'] and 'markup' in e and x.get('kind') != 'withdrawn' and not markup_problem(e['markup'], x['card']):
        x['markup'] = whole(e['markup'])
    was = read_was(e.get('was'))
    if was:
        x['was'] = was
    return x


def archived_subs(data):
    """The sends a rounds/<round>-answered.json of this version keeps, by id."""
    subs = {}
    for s in data.get('submissions') or []:
        if not (isinstance(s, dict) and isinstance(s.get('id'), str) and s['id'] and s.get('source') in ('page', 'chat', 'legacy')
                and isinstance(s.get('cards'), dict)):
            continue
        cards = {cid: x for cid, x in ((cid, archived_entry(e)) for cid, e in s['cards'].items()) if x and isinstance(cid, str)}
        at = send_time(s.get('at'))
        sub = {'id': s['id'], 'source': s['source'], 'at': at, 'time': s['time'] if isinstance(s.get('time'), str) else stamp(at),
               'thread': s['thread'] if isinstance(s.get('thread'), str) and s['thread'] else None, 'cards': cards}
        if s['source'] == 'page':
            parts = [{'cards': [c for c in x['cards'] if isinstance(c, str)], 'state': x['state'],
                      **({'at': send_time(x['at'])} if send_time(x.get('at')) else {})} for x in s.get('parts') or []
                     if isinstance(x, dict) and isinstance(x.get('cards'), list) and x.get('state') in PART_RANK]
            sub.update(threads=[t for t in s.get('threads') or [] if isinstance(t, str) and t], parts=parts,
                       total=len(parts) or (s['total'] if isint(s.get('total')) else 1))
            if short_name(s.get('to')):
                sub['to'] = s['to']
        if s['source'] == 'legacy':
            sub['waiting'] = [c for c in s.get('waiting') or [] if isinstance(c, str)]
        sub['status'] = sub_status(sub)
        subs[sub['id']] = sub
    return subs


def converted_subs(data):
    """The sends a rounds/<round>-answered.json from an earlier version keeps, in this version's shape. From an earlier
    0.6 build (v2): every send, its fingerprints worked out again. From older files: the answers given in chat, and the
    sends a page posted with Claude's replies to them, as an older page's (by their words). Answers copied from
    drafts never carry over."""
    work = data.get('submissions') if isinstance(data.get('submissions'), list) else []
    v2 = isinstance(data.get('answered'), dict) and data['answered'].get('v') == 2
    subs = {}
    for s in work:
        if not (isinstance(s, dict) and isinstance(s.get('id'), str) and s['id'] and isinstance(s.get('cards'), dict)):
            continue
        source = s.get('source') if s.get('source') in ('page', 'chat', 'legacy') else 'page'
        at = send_time(s.get('at'))
        sub = {'id': s['id'], 'source': source, 'at': at, 'time': stamp(at),
               'thread': s['thread'] if isinstance(s.get('thread'), str) and s['thread'] else None, 'cards': {}}
        part_of = {}
        if v2 and source == 'page':
            total = s['total'] if isint(s.get('total')) and s['total'] >= 1 else 1
            posted = s['postedParts'] if isint(s.get('postedParts')) else 0
            lists = [x.get('cards') for x in s.get('parts') or [] if isinstance(x, dict) and isinstance(x.get('cards'), list)]
            if len(lists) != total:
                lists = [list(s['cards'])] + [[] for _ in range(total - 1)]
            sub.update(total=total, threads=[sub['thread']] if sub['thread'] else [],
                       parts=[{'cards': [c for c in ids if isinstance(c, str)], 'state': 'confirmed' if i < posted
                               else 'dropped' if s.get('status') == 'dropped' else 'unknown'} for i, ids in enumerate(lists)])
            part_of = {c: i for i, ids in enumerate(lists) for c in ids if isinstance(c, str)}
        elif not v2 and source == 'page':           # an older file's send: what posted, as an older page's
            source = sub['source'] = 'legacy'
        sub_reply = s.get('reply') if s.get('reply') in ('replied', 'resolved') else None
        flags = any(isinstance(e, dict) and 'posted' in e for e in s['cards'].values())
        for cid, e in s['cards'].items():
            if not (isinstance(cid, str) and isinstance(e, dict) and e.get('kind') in ENTRY_KINDS and isinstance(e.get('state'), dict)):
                continue
            if not v2 and source == 'legacy' and (e.get('posted') is not True if flags else s.get('delivery') != 'sent'):
                continue                             # never confirmed as posted
            st = clean_state(e['state'])
            loose = source == 'legacy' or not v2
            sig = '' if loose else e['sig'] if isinstance(e.get('sig'), str) else ''
            x = {'kind': e['kind'], 'rev': 0 if not v2 and source == 'legacy' else e['rev'] if isint(e.get('rev')) else 0,
                 'hash': loose_hash(st) if loose else state_hash(st, sig), 'sig': sig,
                 'supersedes': [y for y in e.get('supersedes') or [] if isinstance(y, str)] if v2 and isinstance(e.get('supersedes'), list) else [],
                 'state': st, 'card': None if loose else read_card(e.get('card'), sig), 'part': part_of.get(cid)}
            if loose:
                x['loose'] = True
            reply = e.get('reply') if v2 else sub_reply
            if reply in ('replied', 'resolved'):
                x['reply'] = {'status': reply, 'part': x['part'], 'rev': x['rev'], 'hash': x['hash']}
            was = read_was(e.get('was'))
            if was and was['state'] != clean_state(None):
                x['was'] = was
            sub['cards'][cid] = x
        if sub['cards']:
            if source == 'legacy':
                sub['waiting'] = []
            sub['status'] = sub_status(sub)
            subs[sub['id']] = sub
    return subs


def read_saved(path):
    """rounds/<round>-answered.json as it is on disk: (what it holds, its bytes), or (None, None) when there is none. One
    that isn't JSON, or whose answers are damaged (a field written twice, a number no page could write), stops the
    command: it holds Claude's replies and the answers accepted in chat, which no db holds, so it is never read in part
    nor written over."""
    try:
        with open(path, 'rb') as f:
            raw = f.read()
    except FileNotFoundError:
        return None, None
    except OSError as e:
        die(f'could not read {show(path)}: {e.strerror}. Nothing was changed.')
    try:
        data = strict_decoder().decode(raw.decode('utf-8'))
        # Its answers are held to damage(); the round's own fields beside them are copied from round.json as they were.
        why = (f'its field "{one_line(data.twice)}" is written twice' if getattr(data, 'twice', None) is not None
               else damage([data.get(k) for k in ('answered', 'submissions', 'answers')]) if isinstance(data, dict) else '')
    except UnicodeDecodeError:
        why = 'it is not UTF-8 text'
    except json.JSONDecodeError as e:
        why = f'it is not valid JSON (line {e.lineno}: {e.msg})'
    if why:
        die(f'{show(path)} is damaged: {why}. It holds your replies and the answers accepted in chat, which the db does not, so '
            'nothing in it was read and it is left as it is: look at it (or ask the owner) before reading this round again. '
            'Nothing was changed.')
    return json.loads(raw), raw          # read again as plain JSON: the round's own fields go back out as they came


def save_round_file(path, data, was):
    """Writes rounds/<round>-answered.json whole. Where there was none (was is None) it is created only if still absent:
    a hard link of the finished file, or an exclusive create where the disk has no hard links. Otherwise it is replaced
    only while it still holds the bytes this run read (was), so what another run saved meanwhile is never written over.
    Two runs at the very same instant could still both pass that look; each then holds a whole file, never half of one."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, indent=1) + '\n'
    tmp = f'{path}.{os.getpid()}-{os.urandom(3).hex()}.tmp'
    taken = (f'{show(path)} changed while this ran (another run saved it), so this reading was not saved over it: run this '
             'again, which reads it as it is now. Nothing was changed.')
    try:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(text)
        if was is None:
            try:
                os.link(tmp, path)
            except FileExistsError:
                die(taken)
            except OSError:
                try:
                    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
                except FileExistsError:
                    die(taken)
                with os.fdopen(fd, 'w', encoding='utf-8') as f:
                    f.write(text)
            return
        try:
            with open(path, 'rb') as f:
                now = f.read()
        except FileNotFoundError:
            now = None
        if now != was:
            die(taken)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def load_archive(path):
    """The answers Claude saved for this round: (the file, its sends, Claude's summaries, whether it came from an earlier
    version, its bytes as read: None when there was none). A file from an earlier version is read into this version's
    shape (converted_subs); its summaries stay only where they still sum up the answer that stands (summaryFor is set
    again). A damaged file stops the command (read_saved)."""
    data, raw = read_saved(path)
    if data is None:
        return {}, {}, {}, False, None
    if not isinstance(data, dict):
        die(f'{show(path)} is not a record of answers; move it aside and run this again. Nothing was changed.')
    ans = data.get('answered') if isinstance(data.get('answered'), dict) else {}
    answers = data.get('answers') if isinstance(data.get('answers'), dict) else {}
    current = ans.get('v') == 3
    summaries = {}
    for cid, x in answers.items():
        if isinstance(x, dict) and isinstance(x.get('summary'), str) and x['summary'].strip():
            summaries[cid] = {'summary': x['summary'], 'summaryFor': x.get('summaryFor') if current else None, 'content': content_key(x)}
    return data, (archived_subs(data) if current else converted_subs(data)), summaries, not current, raw


def draft_news(name, doc, heads, chat=False, pub_sig=None, pub_card=None):
    """What a card's draft is beside the answers that stand for it: (what, why), or ('new', the entry to record) when
    chat is True (the reviewer said in chat to use their saved answers) and it can be used. A draft is read against the
    card as the reviewer's page shows it (pub_sig and pub_card, from published.json), never against round.json."""
    v = doc.get('v')
    top = latest_of(heads)
    said = answer_of(doc)
    holds = bool(said['picks'] or said['verdict'] or said['note'] or said['notes'])
    answered = any(e['kind'] in ('answer', 'later') for s, e in heads)
    if v not in (2, 3):
        if top and top[1].get('loose') and top[1]['hash'] == loose_hash(doc):
            return 'same', ''
        if not holds:
            return 'empty', ''
        return 'old-page', 'an older page saved it, with no note of the card it answered: ask them to open the page and send it'
    if not (isint(doc.get('rev')) and doc['rev'] >= 1):
        return 'inconsistent', f'{one_line(name)} is inconsistent: its revision is not a whole number from 1'
    h = answer_hash(doc)
    if v == 3 and doc.get('hash') != h:
        return 'inconsistent', f'{one_line(name)} is inconsistent: its hash is not the answer it holds'
    if top and ((top[1]['hash'] == loose_hash(doc)) if top[1].get('loose') else (top[1]['rev'], top[1]['hash']) == (doc['rev'], h)):
        return 'same', ''
    if not holds and not answered:
        return 'empty', ''
    if doc.get('conflict'):
        return 'conflict', 'two different answers are saved for this card: ask the reviewer which one stands'
    sent = [(s, e) for s, e in heads if not e.get('loose')]
    if sent:
        s, e = max(sent, key=lambda x: (x[1]['rev'], x[0]['id']))
        if doc['rev'] <= e['rev']:
            return 'older', f'this draft is older than the answer in send {one_line(s["id"])}'
    split = sorted(s['id'] for s, e in heads) if len({e['hash'] for s, e in heads}) > 1 else []
    chose = doc.get('resolves') if isinstance(doc.get('resolves'), list) else []
    if split and not set(split) <= {x for x in chose if isinstance(x, str)}:
        return 'split', (f'two different answers stand for this card (sends {", ".join(one_line(x) for x in split)}): the reviewer '
                         'chooses between them on the page')
    if not chat:
        return 'waiting', ''
    seen = doc.get('seen') if isinstance(doc.get('seen'), dict) else {}
    sig = seen.get('sig') if isinstance(seen.get('sig'), str) else ''
    if not sig:
        return 'changed', "it doesn't say which version of the card it answered: ask them to look at it again on the page"
    if not pub_sig:
        return 'changed', "the card isn't on the published page: ask them to look at it again on the page"
    if sig != pub_sig:
        return 'changed', 'the card changed after they answered it: ask them to look at it again on the page'
    card = read_card(pub_card)
    if card is None:
        return 'stop', sig
    st = clean_state(doc, note_ok(doc))
    why = fit_problem(card, st)
    if why:
        return 'misfit', f"it doesn't fit the card as published ({why}): ask them to answer it again on the page"
    kind = kind_of(card, st)
    if kind not in ('answer', 'later') and answered:
        kind = 'withdrawn'                              # they cleared an answer that stands: any note goes with it
    if not kind:
        return 'empty', ''
    e = {'kind': kind, 'rev': doc['rev'], 'hash': h, 'sig': sig, 'supersedes': sorted(s['id'] for s, x in heads), 'state': st,
         'card': card, 'part': None}
    e['state'] = whole(e['state'])
    if split:
        e['resolves'] = split
    if heads:
        s, x = max(heads, key=lambda y: (y[1]['rev'], y[0]['id']))
        e['was'] = {'sub': s['id'], 'kind': x['kind'], 'state': x['state'], 'card': x.get('card')}
    return 'new', e


def published_sigs(d, rid):
    """Each card's signature as the reviewer's page shows it: what the last publish of this round recorded ({} before)."""
    state = read_published(d)
    return {k: v for k, v in state['sigs'].items() if isinstance(k, str) and isinstance(v, str)} if state.get('round') == rid else {}


def entries_by_card(subs):
    per = {}
    for s in subs.values():
        for cid, e in s['cards'].items():
            per.setdefault(cid, []).append((s, e))
    return per


def went_at(s, e):
    """When Comments took an answer: the time its own part was confirmed, else its send's."""
    parts, i = s.get('parts') or [], e.get('part')
    return (parts[i].get('at') if isint(i) and 0 <= i < len(parts) else 0) or s.get('at') or 0


def answer_marks(d, rid, card_ids=None):
    """From rounds/<round>-answered.json, for the page: every answer Claude knows for each card (sent, accepted in chat,
    or sent from an older page), with what it replaced; the cards whose latest answer Claude replied to or resolved; and
    how many cards' latest answer was sent and how many accepted in chat; and the cards whose latest answer Claude
    recorded as run, or as failed to run (ran_of); and those left for later with words from Claude (told). (entries,
    settled, counts, old, ran, told): old is True when the file is from an earlier version and says nothing here until answered reads it again."""
    counts = {'sent': 0, 'chat': 0}
    data, _ = read_saved(os.path.join(d, 'rounds', f'{rid}-answered.json'))
    if data is None:
        return {}, {}, counts, False, {}, {}
    if not (isinstance(data, dict) and isinstance(data.get('answered'), dict) and data['answered'].get('v') == 3):
        return {}, {}, counts, True, {}, {}
    entries, settled, ran, told = {}, {}, {}, {}
    for cid, items in entries_by_card(archived_subs(data)).items():
        if card_ids is not None and cid not in card_ids:
            continue
        entries[cid] = []
        for s, e in sorted(items, key=lambda x: (x[0]['at'] or 0, x[0]['id'])):
            x = {'sub': s['id'], 'source': s['source'], **({'to': s['to']} if s.get('to') else {}), 'part': e.get('part'), 'rev': e['rev'], 'hash': e['hash'], 'kind': e['kind'], 'at': went_at(s, e),
                 'supersedes': list(e['supersedes']), 'state': {k: e['state'][k] for k in ('picks', 'verdict', 'note', 'notes', 'useNote', 'kept', 'versions') if k in e['state']}}
            if e.get('resolves'):
                x['resolves'] = list(e['resolves'])
            if e.get('card'):
                x['card'] = e['card']
            entries[cid].append(x)
        heads = heads_of(items)
        mark, top, run = settled_of(heads), latest_of(heads), ran_of(heads)
        if mark:
            settled[cid] = mark
        if run:
            ran[cid] = run
        answer = settled_of(heads, True)
        if answer:
            told[cid] = answer
        if top:
            counts['chat' if top[0]['source'] == 'chat' else 'sent'] += 1
    return entries, settled, counts, False, ran, told


# ---------------------------------------------------------------- the round index and lessons

def lessons_path(d, rid):
    return os.path.join(d, 'rounds', f'{rid}-lessons.json')


def read_lessons(d, rid):
    """Claude's lessons for a round, kept apart from the saved answers and the reviewer's words."""
    try:
        with open(lessons_path(d, rid), encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(data, dict) or data.get('round') not in (None, rid):
        return {}
    out = {}
    for k in ('why', 'next', 'notes'):
        if isinstance(data.get(k), str) and data[k].strip():
            out[k] = data[k].strip()
    if isinstance(data.get('deadEnds'), list):
        xs = [x.strip() for x in data['deadEnds'] if isinstance(x, str) and x.strip()]
        if xs:
            out['deadEnds'] = xs
    return out


def index_safe(text):
    """A line for rounds/index.md: keys and home or temporary folders removed (the public-repo rule and the page's
    leak rule apply to this local record too)."""
    t = str(text if text is not None else '')
    for _, shape in SECRET_SHAPES:
        t = shape.sub('[removed]', t)
    return PATH_SHAPES.sub('[removed]', t)


def index_outcome(a):
    """(outcome, category) for one saved answer: what the reviewer decided, in a few plain words."""
    a = a if isinstance(a, dict) else {}
    kind = a.get('kind')
    if kind == 'conflict':
        return 'Two different answers', 'conflict'
    if kind == 'later' or (kind is None and a.get('verdict') == 'later'):
        return 'Decide later', 'later'
    if kind == 'withdrawn' or a.get('withdrawn') is True:
        return 'Withdrawn', 'withdrawn'
    if kind == 'note':
        return 'Note only (not an answer)', 'note'
    picks = [p for p in (a.get('picked') or []) if isinstance(p, dict)]
    if kind == 'answer' or picks or a.get('verdict') == 'none' or a.get('useNote'):
        if a.get('verdict') == 'none':
            return 'None of these', 'answer'
        if picks:
            labels = [str(p.get('label') or p.get('id') or '') + (' (edited)' if p.get('version') else '') for p in picks]
            return 'Picked: ' + ', '.join(x for x in labels if x), 'answer'
        if a.get('useNote'):
            return 'Answered in a note', 'answer'
        return 'Answered', 'answer'
    return 'No answer', 'none'


def round_summary(data):
    """One saved round, read for the index: its cards in order, each with what was
    decided (outcome and category), the work link the answer was given under and its states, and the round's counts.
    Built only from the saved round file; never a note's words."""
    raw_cards = [c for c in (data.get('cards') or []) if isinstance(c, dict) and isinstance(c.get('id'), str)]
    card_map = {c['id']: c for c in raw_cards}
    answers = data.get('answers') if isinstance(data.get('answers'), dict) else {}
    v3 = isinstance(data.get('answered'), dict) and data['answered'].get('v') == 3
    subs = archived_subs(data) if v3 else {}
    per = entries_by_card(subs) if subs else {}
    order = [c['id'] for c in raw_cards]
    extra = list(answers) + [cid for s in subs.values() for cid in s['cards']]
    for cid in extra:
        if isinstance(cid, str) and cid not in order:
            order.append(cid)
    counts = {'answer': 0, 'later': 0, 'withdrawn': 0, 'conflict': 0, 'note': 0, 'none': 0, 'info': 0, 'settled': 0, 'supersedes': 0,
              'approved': 0, 'changes': 0}
    rows = []
    for cid in order:
        a = answers.get(cid) if isinstance(answers.get(cid), dict) else {}
        shot = a.get('card') if isinstance(a.get('card'), dict) else {}
        saved = card_map.get(cid) or {}
        card_title = one_line(shot.get('title') or saved.get('title') or cid) or cid
        # The work link the answer was given under: the card as sent, even when that had none. Two different
        # answers keep one only where every send that holds them agrees; an older answer kept no copy of its card,
        # so its link is unknown. Only a card nobody answered shows its saved link.
        if not a:
            links = [saved.get('work')]
        elif shot:
            links = [shot.get('work')]
        elif a.get('kind') == 'conflict' and v3:
            links = [(e.get('card') or {}).get('work') if isinstance(e.get('card'), dict) else None
                     for _, e in heads_of(per.get(cid, []))]
        else:
            links = [None]
        links = {x.strip() if isinstance(x, str) else '' for x in links}
        work = links.pop() if len(links) == 1 else ''
        outcome, cat = index_outcome(a)
        # A card with nothing to pick (mode none): its note is the answer, and without one it had nothing to decide.
        if (shot.get('mode') or saved.get('mode')) == 'none':
            if cat == 'note':
                outcome, cat = 'Note', 'answer'
            elif cat == 'none':
                outcome, cat = 'Nothing to decide', 'info'
        # A verdict card (Approve or Needs changes) is counted as approved or needing changes.
        verdict = None
        choices = shot.get('choices') or saved.get('choices') or []
        ids = [p.get('id') for p in a.get('picked') or [] if isinstance(p, dict)]
        if cat == 'answer' and [(x.get('id'), x.get('label')) for x in choices if isinstance(x, dict)] == \
                [(x['id'], x['label']) for x in VERDICT_CHOICES] and len(ids) == 1:
            verdict = 'approved' if ids[0] == 'approve' else 'changes'
            counts[verdict] += 1
        counts[cat] += 1
        states = []
        if cat == 'withdrawn':
            states.append('withdrawn')
        if v3:
            mark = settled_of(heads_of(per.get(cid, [])))
            if mark:
                states.append(f'settled (send {one_line(mark["sub"])})')
                counts['settled'] += 1
        repl = a.get('replaces') if isinstance(a.get('replaces'), list) else []
        if repl:
            states.append('supersedes send ' + ', '.join(one_line(x) for x in repl))
            counts['supersedes'] += 1
        rows.append({'id': cid, 'title': card_title, 'outcome': outcome, 'cat': cat, 'work': work, 'states': states, 'verdict': verdict,
                     'picks': [i for i in ids if isinstance(i, str)] if cat == 'answer' else [],
                     'informs': (shot.get('mode') or saved.get('mode')) == 'none'})
    return {'title': one_line(data.get('title') or ''), 'rows': rows, 'counts': counts}


def round_index_text(d, costs=None):
    """The compact Markdown index of saved rounds, built only from rounds/<round>-answered.json and lessons files."""
    if costs is None:
        try:
            with open(os.path.join(d, 'costs.json'), encoding='utf-8') as f:
                costs = json.load(f)
        except (OSError, json.JSONDecodeError):
            costs = {}
    rounds = archived_rounds(d, costs if isinstance(costs, dict) else {})
    if not rounds:
        return None
    lines = ['# Answered rounds', '']
    for rid, data in rounds:
        title = one_line(data.get('title') or rid)
        sm = round_summary(data)
        counts, order = sm['counts'], sm['rows']
        rows = []
        for r in order:
            tail = [r['outcome']]
            if r['work']:
                tail.append('work: ' + one_line(r['work']))
            tail.extend(r['states'])
            rows.append(f'- **{r["title"]}** [{r["id"]}]: ' + ' · '.join(tail))
        lines.append(f'## {rid} · {title}')
        count_line = (f'Counts: {len(order)} cards · {counts["answer"]} answered · {counts["later"]} left for later · '
                      f'{counts["withdrawn"]} withdrawn · {counts["conflict"]} two answers · {counts["none"]} unanswered')
        if counts['note']:
            count_line += f' · {counts["note"]} note only'
        if counts['info']:
            count_line += f' · {counts["info"]} with nothing to decide'
        if counts['settled']:
            count_line += f' · {counts["settled"]} settled'
        if counts['supersedes']:
            count_line += f' · {counts["supersedes"]} superseding'
        lines.append(count_line)
        lines.extend(rows)
        lessons = read_lessons(d, rid)
        if lessons:
            lines.append("")
            lines.append("Claude's lessons (not the reviewer's words):")
            if lessons.get('why'):
                lines.append('- Why chosen: ' + one_line(lessons['why']))
            if lessons.get('deadEnds'):
                lines.append('- Dead ends:')
                lines.extend('  - ' + one_line(x) for x in lessons['deadEnds'])
            if lessons.get('next'):
                lines.append('- Do differently next time: ' + one_line(lessons['next']))
            if lessons.get('notes'):
                lines.append('- Notes: ' + one_line(lessons['notes']))
        lines.append('')
    return index_safe('\n'.join(lines).rstrip() + '\n')


def write_round_index(d, costs=None):
    """Write rounds/index.md when there are saved rounds and its content changed; returns its path or None."""
    text = round_index_text(d, costs)
    if text is None:
        return None
    path = os.path.join(d, 'rounds', 'index.md')
    try:
        with open(path, encoding='utf-8') as f:
            if f.read() == text:
                return path
    except OSError:
        pass
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    return path


def lesson_problem(text):
    """Why a lesson may not be stored: a key, home folder or absolute path token (/..., ~/..., $HOME/..., C:\\...);
    the kind only, never its value."""
    found = leaks_in(text)
    if found:
        return sorted(kind for kind, _ in found)[0]
    path_token = re.compile(
        r'(?<![\w:/.])(?:'
        r'/(?!/)[^\s"\'<>)\]]+'
        r'|~[\\/][^\s"\'<>)\]]*'
        r'|\$(?:HOME|\{HOME\})[\\/][^\s"\'<>)\]]*'
        r'|%[A-Za-z_][A-Za-z0-9_]*%[\\/][^\s"\'<>)\]]*'
        r'|[A-Za-z]:[\\/][^\s"\'<>)\]]*'
        r'|\\\\[^\s"\'<>)\]]+'
        r')')
    if path_token.search(text):
        return 'an absolute path'
    return None


def cmd_lessons(a):
    d = os.path.abspath(a.dir)
    rid = a.round
    if not rid:
        try:
            with open(os.path.join(d, 'round.json'), encoding='utf-8') as f:
                rid = round_id(json.load(f))
        except (OSError, json.JSONDecodeError):
            saved = archived_rounds(d)
            rid = saved[-1][0] if saved else None
    if not rid or not ID.match(str(rid)):
        die('no round to keep lessons for: give --round <round id> (letters, digits, - and _)')
    rid = str(rid)
    path = lessons_path(d, rid)
    if os.path.exists(path):
        try:
            with open(path, encoding='utf-8') as f:
                raw = json.load(f)
        except (OSError, json.JSONDecodeError) as e:
            die(f'{show(path)} is not readable as a lessons record: {e}. Fix or remove it. Nothing was changed.')
        if not isinstance(raw, dict) or raw.get('round') not in (None, rid):
            die(f'{show(path)} is not a lessons record for {rid}. Fix or remove it. Nothing was changed.')
    existing = read_lessons(d, rid)
    updates = {}
    if a.file is not None:
        try:
            with open(a.file, encoding='utf-8') as f:
                text = f.read()
        except OSError:
            die(f'cannot read the lessons file {show(a.file)}')
        if a.file.lower().endswith('.json'):
            try:
                data = json.loads(text)
            except json.JSONDecodeError as e:
                die(f'the lessons file is not valid JSON (line {e.lineno}): {e.msg}')
            if not isinstance(data, dict):
                die('the lessons JSON file must be an object with why, deadEnds, next or notes')
            unknown = sorted(set(data) - {'why', 'deadEnds', 'dead_ends', 'next', 'notes', 'text'})
            if unknown:
                die('the lessons JSON file has unknown fields: ' + ', '.join(unknown))
            for k in ('why', 'next', 'notes'):
                if k in data:
                    if not isinstance(data[k], str):
                        die(f'the lessons file field "{k}" must be words')
                    updates[k] = data[k]
            if 'text' in data:
                if not isinstance(data['text'], str):
                    die('the lessons file field "text" must be words')
                updates['notes'] = data['text']
            dead = data.get('deadEnds', data.get('dead_ends'))
            if dead is not None:
                if not (isinstance(dead, list) and all(isinstance(x, str) for x in dead)):
                    die('the lessons file field "deadEnds" must be a list of lines')
                updates['deadEnds'] = dead
        else:
            updates['notes'] = text
    for key, val in (('why', a.why), ('next', a.next), ('notes', a.text)):
        if val is not None:
            updates[key] = val
    if a.dead_end is not None:
        updates['deadEnds'] = list(a.dead_end)
    show_only = a.show or not updates
    if show_only:
        if not existing:
            print(f'No lessons recorded for {rid}.')
            return
        print(f'Lessons for {rid} (Claude’s notes, not the reviewer’s words):')
        if existing.get('why'):
            print('  Why chosen: ' + existing['why'])
        for x in existing.get('deadEnds', []):
            print('  Dead end: ' + x)
        if existing.get('next'):
            print('  Do differently next time: ' + existing['next'])
        if existing.get('notes'):
            print('  Notes: ' + existing['notes'])
        return
    rec = {k: existing[k] for k in ('why', 'deadEnds', 'next', 'notes') if k in existing}
    for key, val in updates.items():
        val = val.strip() if isinstance(val, str) else val
        if key == 'deadEnds':
            xs = [x.strip() for x in val if x.strip()]
            if xs:
                rec['deadEnds'] = xs
            else:
                rec.pop('deadEnds', None)
        elif val:
            rec[key] = val
        else:
            rec.pop(key, None)
    for key in ('why', 'next', 'notes'):
        if key in rec:
            bad = lesson_problem(rec[key])
            if bad:
                die(f'the lessons for {rid} contain {bad}; remove it (lessons are stored in the project folder, never keys or absolute paths). Nothing was changed.')
    for x in rec.get('deadEnds', []):
        bad = lesson_problem(x)
        if bad:
            die(f'the lessons for {rid} contain {bad}; remove it (lessons are stored in the project folder, never keys or absolute paths). Nothing was changed.')
    out = {'round': rid, 'updatedAt': now_iso(), **rec}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write_json(path, out)
    write_round_index(d)
    print(f'Saved lessons for {rid} in {show(path)} (kept apart from the reviewer’s words).')


def cmd_ran(a):
    """Claude's record that what a card's latest answer set going (its action) ran, or didn't (--failed, with why, and
    --changed, what it had already changed when it stopped partway), or neither yet (--open). Only for that exact answer: a later answer is Recorded, not run again. The page shows it after
    sync, beside the answer, never as the answer."""
    d = os.path.abspath(a.dir)
    p = Problems()
    cfg = load_config(d, p)
    rnd = load_round(d, cfg, p, check_media=False)
    p.warnings = []
    p.stop_if_any('ROUND HAS PROBLEMS')
    rid, cid = rnd['id'], a.card
    card = next((c for c in rnd['cards'] if c['id'] == cid), None)
    if not card:
        die(f'no card "{cid}" in {rid}. Nothing was changed.')
    path = os.path.join(d, 'rounds', f'{rid}-answered.json')
    if not os.path.exists(path):
        die(f'no answers saved for {rid} yet: read them with supersteward.py answered first. Nothing was changed.')
    data, subs, _, converted, was = load_archive(path)
    if converted:
        die(f'{show(path)} is from an earlier Supersteward: run supersteward.py answered once to update it. Nothing was changed.')
    heads = heads_of(entries_by_card(subs).get(cid, []))
    top = latest_of(heads)
    if not top:
        die(f'"{cid}" has ' + ('two different answers: ask the reviewer which holds' if heads else 'no answer that was sent')
            + '. Nothing was changed.')
    sub, e = top
    if not (e.get('card') or {}).get('action'):
        die(f'"{cid}" as the reviewer saw it says nothing runs once it is answered (no "action" on the card), so there is no run '
            'to record. Nothing was changed.')
    pub = read_published(d)
    shown = ((pub.get('cards') or {}).get(cid) or {}) if pub.get('round') == rnd['id'] else {}
    if unpublished_action(card, e, shown):
        die(f'"{cid}"\'s answer carries a copy of the card naming an action you never published with it, so there is no run '
            'to record (if you did publish it, run supersteward.py published after publishing, then answered again); else ask '
            'the reviewer in chat what they meant. Nothing was changed.')
    if not sets_going(card, e, shown):
        die(f'"{cid}"\'s answer ({full_words(e["card"], e["state"])}) sets nothing going: only an answer does (Approve, on a '
            'verdict card), never None of these, Decide later or Needs changes. Nothing was changed.')
    def plain_line(name, text):
        text = text.strip()
        bad = lesson_problem(text) if text else None
        if not text or '\n' in text or len(text) > 200 or bad:
            die(f'{name} is one plain line of at most 200 characters' + (f'; this one holds {bad}' if bad else '') + '. Nothing was changed.')
        return text
    if a.changed is not None and a.failed is None:
        die('--changed says what had already changed when a run stopped partway, so it goes only with --failed "<why>". Nothing was changed.')
    why = None if a.failed is None else plain_line('--failed "<why>"', a.failed)
    changed = None if a.changed is None else plain_line('--changed "<what had already changed>"', a.changed)
    same = [(s, x) for s, x in heads if x['hash'] == e['hash']]
    for s in data.get('submissions') or []:
        for x_sub, x in same:
            if isinstance(s, dict) and s.get('id') == x_sub['id'] and isinstance((s.get('cards') or {}).get(cid), dict):
                s['cards'][cid].pop('ran', None)
    if not a.open:
        rec = next(s for s in data['submissions'] if isinstance(s, dict) and s.get('id') == sub['id'])
        rec['cards'][cid]['ran'] = {'ok': why is None, 'at': int(dt.datetime.now().timestamp() * 1000), 'rev': e['rev'], 'hash': e['hash'],
                                    **({'why': why} if why else {}), **({'changed': changed} if changed else {})}
    data['answered']['updatedAt'] = now_iso()
    save_round_file(path, data, was)
    said = 'not run yet (Recorded, not run)' if a.open else 'ran' if why is None else 'didn\'t run'
    print(f'Marked "{cid}" as {said}, for its answer in send {one_line(sub["id"])}. The page shows it once you sync: '
          f'supersteward.py sync {a.dir}, then db_write "progress/now".'
          + (' If it stopped partway, run this again with --changed "<what had already changed>" too, or "not known".' if why and not changed else ''))


def cmd_answered(a):
    d = os.path.abspath(a.dir)
    p = Problems()
    cfg = load_config(d, p)
    raw = read_json(os.path.join(d, 'round.json'), 'round.json')
    raw = {'cards': raw} if isinstance(raw, list) else raw
    rnd = load_round(d, cfg, p, check_media=False)
    p.warnings = []
    p.stop_if_any('ROUND HAS PROBLEMS')
    rid, title = rnd['id'], rnd['title']
    by_id = {c['id']: c for c in rnd['cards']}
    today = {cid: read_card(card_snapshot(c)) for cid, c in by_id.items()}     # only for an older page's answers, which kept no copy
    order = {c['id']: i for i, c in enumerate(rnd['cards'])}
    in_order = lambda ids: sorted(ids, key=lambda cid: (order.get(cid, len(order)), cid))
    view = lambda cid, e: e.get('card') or today.get(cid) or bare_card(cid)
    if a.status and not (a.thread or a.send or a.use_drafts):
        die(f'--status {a.status} is for one send: name it with --send <its id> or --thread <the thread you replied in> '
            '(the digest lists each send). Nothing was changed.')
    docs, nonempty = db_docs(a.db)
    if nonempty and not docs:
        die('found no answer records in that file; save the db_query result for collection "answers" as it came, and try again. Nothing was changed.')
    pub = read_published(d)
    pub_cards = (pub.get('cards') or {}) if pub.get('round') == rid else {}
    got = read_records(docs, rid, by_id, pub_cards)
    drafts = got['drafts']
    if docs and not got['mine']:
        die(f'none of those records are for {rid} ({title}); check the round, or query the db with round == "{rid}". Nothing was changed.')
    if a.use_drafts and not (pub.get('round') == rid and pub.get('cards') is not None):
        die(f'there is no record of the cards as published for {rid}, so their saved answers can\'t be read as they saw them: '
            f'after the next publish run supersteward.py published {a.dir} (it keeps each card as published), then run this again. '
            'Nothing was changed.')
    path = os.path.join(d, 'rounds', f'{rid}-answered.json')
    before, subs, summaries, converted, was = load_archive(path)
    fresh, added, in_copy = set(), {}, {}

    def take(g):
        """One send as read now, joined to what was saved before: parts only move forward, answers are only added."""
        sid, old = g['id'], subs.get(g['id'])
        in_copy[sid] = set(g['cards'])
        if old is None:
            subs[sid] = {k: v for k, v in g.items() if k != 'started'}
            subs[sid].update(time=stamp(g.get('at')), status=sub_status(subs[sid]))
            fresh.add(sid)
            return
        if old['source'] == 'page' and g.get('parts'):
            if len(old.get('parts') or []) == len(g['parts']):
                for x, y in zip(old['parts'], g['parts']):
                    if PART_RANK[y['state']] > PART_RANK[x['state']]:
                        x['state'] = y['state']
                    if y.get('at') and not x.get('at'):
                        x['at'] = y['at']
            elif not old.get('parts'):
                old['parts'], old['total'] = g['parts'], g['total']
            old['threads'] = sorted(set(old.get('threads') or []) | set(g.get('threads') or []))
        old['thread'] = old.get('thread') or g.get('thread')
        if g.get('to') and not old.get('to'):
            old['to'] = g['to']
        new = [cid for cid in g['cards'] if cid not in old['cards']]
        for cid in new:
            old['cards'][cid] = g['cards'][cid]
        if new:
            added.setdefault(sid, []).extend(new)
        if old['source'] == 'legacy':
            old['waiting'] = sorted((set(old.get('waiting') or []) | set(g.get('waiting') or [])) - set(old['cards']))
        old['status'] = sub_status(old)

    def another(sid, g):
        """Whether a send read now isn't the one read before under its id: a send is written once, so its answers never change."""
        old = subs.get(sid)
        if not old:
            return False
        what = lambda e: (e['kind'], e['rev'], e['hash'], e['sig'], e.get('part'), sorted(e['supersedes']))
        both = [(old['cards'][cid], e) for cid, e in g['cards'].items() if cid in old['cards']]
        return old['source'] != g['source'] or any(what(x) != what(y) for x, y in both if not x.get('loose') and not y.get('loose')) \
            or bool(old.get('parts')) and [x['cards'] for x in old['parts']] != [x['cards'] for x in g['parts']]

    unconfirmed = []
    for sid, g in sorted(got['sends'].items()):
        if another(sid, g):
            got['rejected'].append((f'{rid}--send.{sid}', 'it is not the send read before under this id, which stands as it was'))
        elif g['cards'] or sid in subs:
            take(g)
        else:
            unconfirmed.append(g)
    unsure, legacy = [], {}
    for cid, (name, doc, flat) in drafts.items():
        x = legacy_sent(doc, flat)
        if x == 'unsure':
            unsure.append(cid)
        elif x:
            ms, st, rev, h = x
            kind = kind_of(today[cid], st) if cid in today else loose_kind(st)
            if kind:
                legacy.setdefault(ms, {})[cid] = {'kind': kind, 'rev': rev, 'hash': h, 'sig': '', 'supersedes': [], 'state': st,
                                                  'card': None, 'part': None, 'loose': True}
    for ms, cards in sorted(legacy.items()):
        take({'id': f'sent-{ms}', 'source': 'legacy', 'at': ms, 'thread': None, 'cards': cards, 'waiting': []})
    for sid, g in sorted(got['older'].items()):
        take(g)
    heads = {cid: heads_of(v) for cid, v in entries_by_card(subs).items()}

    # Drafts: never answers. Only when the reviewer says in chat to use their saved answers do they become a record of
    # their own, from the chat, read against the cards as published; the page then shows them as accepted in chat.
    pub_sigs = published_sigs(d, rid)
    news = {}
    for cid in in_order(drafts):
        name, doc, flat = drafts[cid]
        ps = pub_sigs.get(cid)
        news[cid] = draft_news(name, doc, heads.get(cid, []), a.use_drafts, ps, (pub_cards.get(cid) or {}).get(ps) if ps else None)
        if missing_saves(doc, got['edits'].get(cid, [])) and news[cid][0] not in ('inconsistent', 'conflict'):
            news[cid] = ('joining', "another tab or device saved an edit this draft doesn't hold yet: ask them to open the page, which "
                                    'shows both, and choose')
        elif dropped_words(doc, got['words'].get(cid, []), (pub_cards.get(cid) or {}).get(ps) if ps else None) and news[cid][0] not in ('inconsistent', 'conflict'):
            news[cid] = ('joining', 'an older page saved it without their own words for the wording they picked: ask them to open the '
                                    'page, which puts them back')
        if news[cid][0] == 'stop':
            die(f'published.json keeps no copy of card {cid} as published (signature {news[cid][1]}), so its saved answer can\'t be '
                f'read as the reviewer saw it. Publish the page again and run supersteward.py published {a.dir}, then run this '
                'again. Nothing was changed.')
    for cid in in_order(set(got['edits']) - set(drafts)):
        news[cid] = ('joining', 'an edit was saved and its draft was not: ask them to open the page, which saves it')
    for cid in in_order(got['damaged'] & set(drafts)):
        news[cid] = ('joining', "a save of this draft is damaged (under Not used), so the draft can't be shown to hold all they "
                                'said: ask them to look at the card on the page and send it')
    waiting_drafts = [] if a.use_drafts else [cid for cid, (k, x) in news.items() if k not in ('same', 'empty', 'older')]
    skipped = [(cid, x) for cid, (k, x) in news.items() if k not in ('new', 'same', 'empty')]
    made = None
    if a.use_drafts:
        cards = {cid: x for cid, (k, x) in news.items() if k == 'new'}
        if cards:
            now = int(dt.datetime.now().timestamp() * 1000)
            made = f'chat-{now:x}{os.urandom(2).hex()}'
            subs[made] = {'id': made, 'source': 'chat', 'at': now, 'time': stamp(now), 'thread': None, 'status': 'accepted',
                          'cards': cards}           # no comment went: accepted, never posted
            fresh.add(made)
            in_copy[made] = set(cards)
            heads = {cid: heads_of(v) for cid, v in entries_by_card(subs).items()}

    def report():
        out = []
        if unconfirmed:
            lines = []
            for g in unconfirmed:
                n = sum(1 for x in g['parts'] if x['state'] == 'confirmed')
                lead = ('never started: nothing went from it.' if not g['started'] else 'nothing confirmed.' if not n else
                        f'{n} of {g["total"]} parts confirmed, but no answer is complete in them yet.')
                lines.append(f'  send {one_line(g["id"])}: ' + ' '.join([lead] + (pending_lines(g) if g['started'] else [])))
            out.append('Not confirmed as sent, so nothing in these counts:\n' + '\n'.join(lines))
        if got['rejected']:
            out.append("Not used: these records don't add up, so nothing in them counts (tell the reviewer if they expected them):\n"
                       + '\n'.join(f'  {one_line(name)} is inconsistent: {why}' for name, why in got['rejected']))
        if unsure:
            out.append(f'Confirm with the reviewer: {", ".join(in_order(unsure))}. An older page marked these sent, but the records can\'t '
                       'show what went (a draft saved after its send or with no save time, or a flat copy). Ask them, or save the '
                       'db_query result as it came.')
        if skipped and a.use_drafts:
            out.append('Not used from their saved answers:\n' + '\n'.join(f'  {cid}: {why}' for cid, why in skipped))
        return out

    if not subs:
        why = report()
        if waiting_drafts:
            why.append(f'The db holds drafts only (answers saved on the page, not sent): {", ".join(waiting_drafts)}. Claude acts only on '
                       'what the reviewer sends. If the reviewer tells you in chat to use their saved answers, run this again with --use-drafts.')
        die(f'nothing sent for {rid} that Claude can act on.\n' + '\n\n'.join(why or [f'The reviewer has not sent any answers for {rid} yet.'])
            + '\nNothing was changed.', 1)

    # Settling: one send, named by --send, --thread or both (then both must match), and only the answers this copy of
    # the records confirms in it (an older copy settles only what it held).
    newly, reopened, not_marked, wordless, unanswered, named = [], [], [], [], [], None
    if a.replies and a.status not in ('replied', 'resolved'):
        die('--replies goes with --status replied (or resolved), for the send you replied to. Nothing was changed.')
    if a.status:
        threads_of = lambda s: set(s.get('threads') or []) | ({s['thread']} if s.get('thread') else set())
        if a.send or a.thread:
            cands = [s for s in subs.values() if (not a.send or s['id'] == a.send) and (not a.thread or a.thread in threads_of(s))]
            if not cands and a.thread:
                taken = sorted(s['id'] for s in subs.values() if a.thread in threads_of(s))
                free = sorted((s for s in subs.values() if s['source'] == 'legacy' and not threads_of(s)), key=lambda s: s['id'])
                if a.send:
                    cands = [s for s in free if s['id'] == a.send]
                elif len(free) > 1:
                    die(f'{len(free)} sends from an older page have no thread yet ({", ".join(s["id"] for s in free)}): name the one you '
                        f'replied to with --send as well as --thread {one_line(a.thread)}. Nothing was changed.')
                elif free:
                    cands = free
                if cands and taken:
                    die(f'thread {one_line(a.thread)} is already send {", ".join(one_line(x) for x in taken)}\'s, so it can\'t be '
                        f'{one_line(cands[0]["id"])}\'s too: name the thread you replied to {one_line(cands[0]["id"])} in. Nothing was changed.')
                for s in cands:
                    s['thread'] = a.thread            # that older send now has the thread the reply went to
            if not cands:
                said = ' and '.join(x for x in (f'called {a.send}' if a.send else '', f'in thread {a.thread}' if a.thread else '') if x)
                die(f'no send {one_line(said)} for {rid}. The sends are: '
                    + ', '.join(f'{one_line(s["id"])} (' + (f'thread {one_line(s["thread"])}' if s.get('thread') else 'from the chat'
                                                            if s['source'] == 'chat' else 'no thread') + ')'
                                for s in sorted(subs.values(), key=lambda s: s['id'])) + '. Nothing was changed.')
            if len(cands) > 1:
                die(f'thread {one_line(a.thread)} holds {len(cands)} sends ({", ".join(one_line(s["id"]) for s in cands)}): name the one '
                    'you replied to with --send. Nothing was changed.')
            named = cands[0]
        elif made:
            named = subs[made]
        else:
            die('nothing new came from the chat this time, so there is no send to mark: name it with --send <its id>. Nothing was changed.')
        if a.status != 'open' and named['source'] != 'chat' and named['id'] not in in_copy:
            die(f"send {one_line(named['id'])} isn't in this copy of the records, so what it holds can't be checked: save the db_query "
                'result for collection "answers" again, as it came, and run this again. Nothing was changed.')
        said = read_replies(a.replies, named['cards'], named['id']) if a.replies else {}
        said_on = lambda: {cid: settled_of(hs) or settled_of(hs, True) for cid, hs in heads.items()}
        was_settled = said_on()
        for cid, e in named['cards'].items():
            if a.status == 'open':
                e.pop('reply', None)
            elif named['source'] == 'chat' or cid in in_copy[named['id']]:
                # A reply's words stay when the same answer is marked again without them (resolved, after replied).
                kept = (e.get('reply') or {}).get('text') if (e.get('reply') or {}).get('hash') == e['hash'] else None
                words = said.get(cid) or kept
                e['reply'] = {'status': a.status, 'part': e.get('part'), 'rev': e['rev'], 'hash': e['hash'], **({'text': words} if words else {})}
                if not words and e['kind'] not in ('later', 'withdrawn'):
                    wordless.append(cid)
                elif not words and e['kind'] == 'later' and e['state']['note']:
                    unanswered.append(cid)
            else:
                not_marked.append(cid)
        now_settled = said_on()
        newly = in_order(cid for cid, m in now_settled.items() if m and m != was_settled.get(cid))
        reopened = in_order(cid for cid, m in was_settled.items() if m and not now_settled.get(cid))

    # Each card's latest answer, or the two it holds; Claude's summaries stay while the answer they sum up stands.
    answers, conflicts, stale, latest = {}, {}, [], {}
    for cid in in_order(heads):
        top = latest_of(heads[cid])
        if top:
            latest[cid] = top
            answers[cid] = saved_answer(top[0], top[1], view(cid, top[1]), [s['id'] for s, e in heads[cid] if s is not top[0]])
        else:
            conflicts[cid] = heads[cid]
            answers[cid] = {'kind': 'conflict', 'conflict': [{'send': s['id'], 'answer': full_words(view(cid, e), e['state'])}
                                                             for s, e in heads[cid]]}
    for cid, sm in summaries.items():
        cur = answers.get(cid) or {}
        if cur.get('hash') and (sm['summaryFor'] == cur['hash'] if sm['summaryFor'] is not None else sm['content'] == content_key(cur)):
            cur.update(summary=sm['summary'], summaryFor=cur['hash'])
        else:
            stale.append(cid)
    if a.summary:
        summary = read_json(a.summary, 'the summary file')
        if not isinstance(summary, dict) or not all(isinstance(v, str) for v in summary.values()):
            die('the summary file must be {"<card id>": "what they decided, in a few words"}. Nothing was changed.')
        for cid, text in summary.items():
            if cid not in by_id:
                die(f'the summary names card "{cid}", which is not in this round. Nothing was changed.')
            if not (answers.get(cid) or {}).get('hash'):
                die(f'the summary names card "{cid}", which has no answer to sum up yet. Nothing was changed.')
            answers[cid].update(summary=text, summaryFor=answers[cid]['hash'])
            if cid in stale:
                stale.remove(cid)

    # The digest: each send with the cards whose latest answer it holds.
    digest = [f'Answers for {one_line(title)} [{rid}]. Words in “quotes” are the reviewer’s own, as they wrote them; every line of '
              'theirs is indented, so none of it can start a card or a send.']
    under = {}
    for cid, (s, e) in latest.items():
        under.setdefault(s['id'], []).append(cid)
    for sub in sorted(subs.values(), key=lambda s: (s.get('at') or 0, s['id'])):
        shown = in_order(under.get(sub['id'], []))
        if not shown:
            continue
        sid = one_line(sub['id'])
        if sub['source'] == 'chat':
            head = f'From the chat ({sid}): their saved answers, accepted because they asked in chat'
        else:
            head = (f'Sent from an older page (send {sid})' if sub['source'] == 'legacy' else f'Send {sid}') \
                + (f' to {one_line(sub["to"])}' if sub.get('to') else '') + (f', thread {one_line(sub["thread"])}' if sub.get('thread') else '')
            n = sum(1 for x in sub.get('parts') or [] if x['state'] == 'confirmed')
            if sub['source'] == 'page' and n < len(sub['parts']):
                head += f', {n} of {len(sub["parts"])} parts confirmed'
            if sub.get('waiting'):
                head += f', cut short: {", ".join(one_line(x) for x in sub["waiting"])} not arrived yet'
        blocks = []
        for cid in shown:
            e = sub['cards'][cid]
            card = view(cid, e)
            line = f'• {one_line(card["title"] or cid)} [{cid}]'
            if cid not in by_id:
                line += ' (no longer in round.json)'
            if sub['id'] not in fresh and cid in added.get(sub['id'], ()):
                line += ' (new: arrived after you last read this send)'
            also = [s['id'] for s, x in heads[cid] if s is not sub]
            more = [f'  The same answer arrived in send{"s" if len(also) > 1 else ""} {", ".join(one_line(x) for x in also)} too.'] if also else []
            blocks.append('\n'.join([line] + answer_lines(e, card, not e.get('card') and cid in today) + more))
        pending = pending_lines(sub) if sub['source'] == 'page' else []
        digest.append(head + (' (new)' if sub['id'] in fresh else '') + ':' + ''.join('\n  ' + x for x in pending) + '\n\n' + '\n\n'.join(blocks))
    if conflicts:
        digest.append("Two different answers, so don't act on these cards yet: ask the reviewer which one stands.\n" + '\n'.join(
            f'  • {one_line(view(cid, hs[0][1])["title"] or cid)} [{cid}]: '
            + '; '.join(f'send {one_line(s["id"])}: {full_words(view(cid, e), e["state"])}' for s, e in hs) for cid, hs in conflicts.items()))
    digest.extend(report())

    # Save what was read: the round, every send that arrived (only ever more of it) and each card's latest answer.
    out = {k: v for k, v in raw.items() if k not in ('answered', 'submissions', 'answers')}
    out['id'], out['title'] = rid, title
    was_v2 = converted and isinstance(before.get('answered'), dict) and before['answered'].get('v') == 2
    old = before.get('answered') if isinstance(before.get('answered'), dict) and (was_v2 or not converted) else {}
    first = before['answered'].get('at') if isinstance(before.get('answered'), dict) else None
    out['answered'] = {'v': 3, 'at': first or now_iso(), 'updatedAt': old.get('updatedAt'), 'status': a.status or old.get('status') or 'open',
                       'statusFor': named['id'] if named else old.get('statusFor'), 'note': a.note or old.get('note') or ''}
    keep = {'page': ('id', 'source', 'to', 'at', 'time', 'thread', 'threads', 'status', 'total', 'parts', 'cards'),
            'legacy': ('id', 'source', 'at', 'time', 'thread', 'status', 'waiting', 'cards'),
            'chat': ('id', 'source', 'at', 'time', 'thread', 'status', 'cards')}
    out['submissions'] = [{k: s[k] for k in keep[s['source']] if k in s} for s in sorted(subs.values(), key=lambda s: (s.get('at') or 0, s['id']))]
    out['answers'] = {cid: answers[cid] for cid in in_order(answers)}
    core = lambda x: json.dumps({**x, 'answered': {k: v for k, v in (x.get('answered') or {}).items() if k != 'updatedAt'}},
                                sort_keys=True, ensure_ascii=False)
    wrote = converted or not before or core(out) != core(before)
    if wrote:
        out['answered']['updatedAt'] = now_iso()
        save_round_file(path, out, was)
    write_round_index(d)

    print('\n\n'.join(digest))
    if was_v2:
        print(f'\nUpdated {show(path)} from an earlier 0.6 build: kept every send it held, with your replies, and your summaries '
              'where they still sum up the answer; the fingerprints are worked out again.')
    elif converted:
        print(f'\nUpdated {show(path)} from an earlier version: kept every send it held (an older page\'s by its words, with your '
              'replies), the answers given in chat, and your summaries where they still sum up the answer; answers it had copied from '
              'drafts, and their words, are gone.')
    if made:
        print(f'\nAccepted their saved answers from the chat as {made}: after the next sync the page shows them as Accepted in chat. '
              'Act on these as their answers.')
    later = [cid for cid in by_id if (answers.get(cid) or {}).get('kind') == 'later']
    withdrawn = [cid for cid in by_id if (answers.get(cid) or {}).get('kind') == 'withdrawn']
    answered = [cid for cid in by_id if (answers.get(cid) or {}).get('kind') == 'answer']
    clash = [cid for cid in by_id if cid in conflicts]
    open_ids = [cid for cid in by_id if cid not in answered and cid not in later]
    print(f'\n{"Saved" if wrote else "No change to"} {show(path)}: {len(answered)} of {len(by_id)} cards answered'
          + (f', {len(later)} left for later ({", ".join(later)})' if later else '')
          + (f', {len(withdrawn)} withdrawn ({", ".join(withdrawn)})' if withdrawn else '')
          + (f', {len(clash)} with two different answers ({", ".join(clash)})' if clash else '') + '.'
          + (f' No answer yet: {", ".join(open_ids)}.' if open_ids else ''))
    if stale:
        print(f'Your summary of {", ".join(in_order(stale))} was for an answer they have since changed, so it is gone; write it again.')
    if waiting_drafts:
        print(f'Drafts not sent yet: {", ".join(waiting_drafts)}. Claude acts only on what the reviewer sends; if they tell you in chat to '
              'use their saved answers, run this again with --use-drafts.')
    if not_marked:
        print(f'Not marked {a.status}: {", ".join(in_order(not_marked))}. This copy of the records doesn\'t confirm their part of send '
              f'{one_line(named["id"])}, so they still wait for your reply; run this again with a copy that does.')
    if newly:
        print(f'{cfg["agent"]} replied, on the page, once you sync: {", ".join(newly)}. Run: supersteward.py sync {a.dir}, then db_write "progress/now".')
    if wordless:
        print(f'The page has no words of yours for {", ".join(in_order(wordless))}: it says only where your reply is. Run this again '
              'with --replies <file>, {"<card id>": "what you replied, in a sentence or two"}, so the reviewer reads it on the card.')
    if unanswered:
        print(f'Their note on a Decide later has no reply from you on the page: {", ".join(in_order(unanswered))}. If it asks something, '
              'answer it with --replies <file>: the card shows your words and stays left for later.')
    if reopened:
        print(f'Open again on the page once you sync: {", ".join(reopened)}. Run: supersteward.py sync {a.dir}, then db_write "progress/now".')
    if a.status in ('replied', 'resolved') and not newly:
        print("Nothing new to mark settled: that send's answers were settled before, were replaced by a later send, or were left for later.")
    # A Decide later waits too while its note, which may ask something, has no reply marked at all.
    waiting_reply = sorted({s['id'] for cid, (s, e) in latest.items() if (e['kind'] != 'later' and not settled_of(heads[cid]))
                            or (e['kind'] == 'later' and e['state']['note'] and not any(x.get('reply') for _, x in heads[cid]))})
    if made and made in waiting_reply:
        print(f'After you reply in chat, run this again with --send {made} --status replied, then sync: the page then shows those answers as {cfg["agent"]} replied.')
        waiting_reply.remove(made)
    if waiting_reply:
        print(f'Waiting for your reply: send {", ".join(waiting_reply)}. After you reply to one, run this again with --send <its id> '
              f'(or --thread <its thread>) and --status replied, then sync: the page then shows its answers as {cfg["agent"]} replied.')
    # A decision is not the action it sets going: until Claude records the run, the page says Recorded, not run. One that
    # didn't run is still to do. Either way, what merges, pushes or publishes waits for the reviewer's words in chat.
    going = {cid: ran_of(heads[cid]) for cid, (s, e) in latest.items() if sets_going(by_id.get(cid), e, pub_cards.get(cid))}
    forged = in_order(cid for cid, (s, e) in latest.items() if e['kind'] == 'answer' and unpublished_action(by_id.get(cid), e, pub_cards.get(cid)))
    if forged:
        print('Set nothing going: ' + ', '.join(f'[{cid}]' for cid in forged) + '. The answer\'s copy of the card names an '
              'action you never published with that card, so that action isn\'t shown here and isn\'t to be run. If you did '
              'publish it, the publish wasn\'t recorded: run supersteward.py published, then this again. Otherwise tell the '
              'reviewer, and ask in chat what they meant.')
    def actions(ids, why=False):
        return '; '.join(f'{one_line(view(cid, latest[cid][1])["title"] or cid)} [{cid}]: {one_line(latest[cid][1]["card"]["action"])}'
                         + (f' ({one_line(going[cid].get("why") or "no reason given")}'
                            + (f'; already changed: {one_line(going[cid]["changed"])}' if going[cid].get('changed') else '') + ')' if why else '') for cid in ids)
    owner_only = (' An action that merges, pushes or publishes never runs on the page\'s answer: ' + OWNER_ONLY_RUN
                  + ', so ask for them there first.')
    waiting_run = in_order(cid for cid, r in going.items() if not r)
    if waiting_run:
        print('Recorded, not run: ' + actions(waiting_run)
              + f'. Once you have run it, record that: supersteward.py ran {a.dir} --card <id> (--failed "<why>" when it '
              'didn\'t run, with --changed "<what had already changed>" when it stopped partway), then sync. The page shows Ran, or Didn\'t run with your reason.' + owner_only)
    failed_run = in_order(cid for cid, r in going.items() if r and not r['ok'])
    if failed_run:
        print('Didn\'t run: ' + actions(failed_run, why=True)
              + f'. Run it again and record it (supersteward.py ran {a.dir} --card <id>, then sync), or tell the reviewer '
              'why it can\'t run.' + owner_only)
    if not a.no_cost:
        costs = cost_load(d)
        r = cost_round(costs, rid, title)
        if r is not None and not r.get('answered'):
            r['answered'] = now_iso()
            write_json(os.path.join(d, 'costs.json'), costs)
            print(f'Time and cost: {rid} answered at {r["answered"]}. Add the weekly limit with: supersteward.py cost {a.dir} answered --usage <percent>')


# ---------------------------------------------------------------- time and cost

def cost_load(d):
    path = os.path.join(d, 'costs.json')
    if not os.path.exists(path):
        return {'rounds': []}
    data = read_json(path, 'costs.json')
    data.setdefault('rounds', [])
    return data


def cost_round(costs, rid, title=None):
    return next((r for r in costs['rounds'] if isinstance(r, dict) and r.get('round') in (rid, title or rid)), None)


def cost_auto_start(d, rnd, costs):
    """Every round is logged, asked for or not: a round with no time and cost entry gets one when it is built or synced.
    Its work began when the last round's answers came in (the moment `answered` stamped), so that is its start; with no
    answers recorded before it, its start is unknown, never now (build and sync come at a round's end). Returns what to say."""
    if not isinstance(costs.get('rounds'), list) or cost_round(costs, rnd['id'], rnd['title']) is not None:
        return ''
    last = next((r for r in reversed(costs['rounds']) if isinstance(r, dict)), None)
    began = last.get('answered') if last and parse_time(last.get('answered')) else None
    # A start taken from the last answers is likely, not recorded (the work may have begun days later): it is marked, so the
    # page never weighs it against the usual or a budget. `cost start --at` gives the real one and clears the mark.
    costs['rounds'].append({'round': rnd['id'], 'title': rnd['title'], **({'started': began, 'startedFrom': 'answers'} if began else {}), 'agents': []})
    write_json(os.path.join(d, 'costs.json'), costs)
    if began:
        return (f'Time and cost: started {rnd["id"]} at {began}, when {last.get("round")}\'s answers came in '
                f'(supersteward.py cost {d} start --at <ISO time> to change it).')
    return (f'warning: time and cost: started {rnd["id"]} with no start time, as no answers are recorded before it, so its time to '
            f'prepare is unknown; give it with: supersteward.py cost {d} start --at <ISO time>')


def say_left_for_later(d, costs):
    """At the start of a round: the decisions put off before, so none of them is forgotten."""
    try:
        with open(os.path.join(d, 'round.json'), encoding='utf-8') as f:
            raw = json.load(f)
    except (OSError, json.JSONDecodeError):
        raw = {}
    cards = raw if isinstance(raw, list) else raw.get('cards', raw.get('items')) if isinstance(raw, dict) else []
    later = left_for_later(d, costs, {c.get('id') for c in cards or [] if isinstance(c, dict)})
    if later:
        print('Left for later or sent back with Needs changes, and not decided since. Bring one back only if it still matters, '
              'as a fresh card under the same id, with nothing picked (the page shows what they said before):')
        for x in later:
            where = f'needs changes since {one_line(x["round"])}' if x['kind'] == 'changes' else f'left in {one_line(x["round"])}'
            print(f'  • {one_line(x["title"])} [{one_line(x["id"])}], {where}'
                  + (f'. Their note: “{one_line(x["note"])}”' if x['note'].strip() else ''))


def dec_text(d):
    """A Decimal in plain decimal words: 92, 92.5, 0.24 (never 9.2E+1)."""
    d = d if isinstance(d, Decimal) else money_dec(d)
    s = format(d.normalize(), 'f')
    return '0' if s in ('-0', '') else s


def fig_dec(v):
    """A work figure as a Decimal, or None when it can't be one (negative or not finite): no figure, never a crash."""
    try:
        return money_dec(v)
    except ValueError:
        return None


def ratio_level(used, budget):
    """Near budget from 80% of it, Over budget past it, in exact decimal arithmetic."""
    if used is None or budget is None or used <= 0 or budget <= 0:
        return None
    r = used / budget
    return 'over' if r > 1 else 'near' if r >= MONEY_NEAR else None


def budget_warnings(d, cfg, costs, usage_now=None, now=None):
    """Plain warnings before a round starts, when a configured budget is near or over, or this week's limit is near
    or used up. Alerts only: nothing here reserves or stops the host's own spend."""
    b = cfg.get('budgets') or {}
    out = []
    rounds = [r for r in costs.get('rounds') or [] if isinstance(r, dict)]
    chosen = None
    for r in reversed(rounds):
        f = round_figures(r)
        if ((f['started'] and f['published']) or f['tokens'] is not None or f['usd'] is not None
                or (f['u0'] is not None and f['u1'] is not None)):
            chosen = r
            break
    if chosen is not None and b:
        f = round_figures(chosen)
        name = str(chosen.get('title') or chosen.get('round') or 'The last round')

        def warn(what, used, budget, used_s, budget_s):
            lvl = ratio_level(used, budget)
            if lvl:
                out.append(f'warning: {name} is {lvl} budget on {what} ({used_s} of {budget_s}).')

        def unknown(what, why):
            out.append(f'warning: {name} has no {what}: {why}, so its budget can\'t be checked.')

        if 'roundHours' in b and f['prepWhy']:
            unknown('time to prepare', f['prepWhy'])
        elif 'roundHours' in b and f['prep'] is not None and chosen.get('startedFrom') == 'answers':
            unknown('recorded start', 'its start was taken from when the last answers came in')
        elif 'roundHours' in b and f['prep'] is not None:
            budget = money_dec(b['roundHours'])
            used = Decimal(str(f['prep'].total_seconds())) / Decimal(3600)
            warn('time to prepare', used, budget, fmt_minutes(float(used * 60)), fmt_minutes(float(budget * 60)))
        if 'roundTokens' in b and f['tokens'] is not None:
            budget = money_dec(b['roundTokens'])
            used = Decimal(f['tokens'])
            warn('tokens', used, budget, fmt_tokens(int(used)), fmt_tokens(int(budget)))
        if 'roundPoints' in b and f['pointsWhy']:
            unknown('weekly usage figure', f['pointsWhy'])
        elif 'roundPoints' in b and f['points'] is not None:
            try:
                used = money_dec(f['u1']) - money_dec(f['u0'])
                budget = money_dec(b['roundPoints'])
                warn('weekly usage', used, budget, dec_text(used) + '%', dec_text(budget) + '%')
            except ValueError:
                pass
        if 'roundUsd' in b and f['usd'] is not None:
            budget = money_dec(b['roundUsd'])
            used = f['usd']
            warn('money', used, budget, money_text(used), money_text(budget))
    # Work budgets: the pieces still logged in work.json.
    if ('workMinutes' in b or 'workTokens' in b) and os.path.exists(os.path.join(d, 'work.json')):
        try:
            with open(os.path.join(d, 'work.json'), encoding='utf-8') as f:
                items = json.load(f).get('items') or []
        except (OSError, json.JSONDecodeError, AttributeError):
            items = []
        for x in items:
            if not (isinstance(x, dict) and x.get('id')):
                continue
            name = f'Work "{one_line(x.get("title") or x["id"])}"'
            if 'workMinutes' in b and isinstance(x.get('minutes'), (int, float)) and not isinstance(x.get('minutes'), bool):
                budget = money_dec(b['workMinutes'])
                used = fig_dec(x['minutes'])
                lvl = ratio_level(used, budget)
                if lvl:
                    out.append(f'warning: {name} is {lvl} budget on minutes ({fmt_minutes(float(used))} of {fmt_minutes(float(budget))}).')
            if 'workTokens' in b and isinstance(x.get('tokens'), (int, float)) and not isinstance(x.get('tokens'), bool):
                budget = money_dec(b['workTokens'])
                used = fig_dec(x['tokens'])
                lvl = ratio_level(used, budget)
                if lvl:
                    out.append(f'warning: {name} is {lvl} budget on tokens ({fmt_tokens(int(used))} of {fmt_tokens(int(budget))}).')
    # This week's limit: from --usage at this start when given; otherwise the newest dated reading among costs.weekly
    # (weekly.at) and each round's weeklyUsage (atAnswer/atEnd timed by answered, atStart timed by started), counted only
    # when it was read in the week now running: after the reset that began it (seven days before weekly.resetsAt), or in
    # the last seven days when no reset is known. An undated reading, or one from a week that has ended, says nothing about
    # this week (the page hides it too).
    pct = None
    now = now or dt.datetime.now(dt.timezone.utc)
    weekly = costs.get('weekly') if isinstance(costs.get('weekly'), dict) else None
    reset = parse_time(weekly.get('resetsAt')) if weekly else None
    week = dt.timedelta(days=7)
    if reset:   # resets come every seven days: the week now running began at the last one before now
        week_start = reset - week if reset > now else reset + ((now - reset) // week) * week
    else:       # no reset recorded: the last seven days, said plainly, since a reading may be from before a reset
        week_start = now - week
    read_at = None
    if usage_now is not None and isinstance(usage_now, (int, float)) and math.isfinite(usage_now):
        try:
            pct = money_dec(usage_now)
        except ValueError:
            pct = None
    if pct is None:
        readings, order = [], 0

        def add_reading(val, when, prio):
            nonlocal order
            if share(val) is None:     # not a share of the week (below 0, above 100, not a number): not recorded
                return
            if week_start is None or when is None or not (week_start < when <= now):
                return
            order += 1
            try:
                readings.append((when.timestamp() if when else None, prio, order, money_dec(val)))
            except ValueError:
                pass

        if weekly:
            add_reading(weekly.get('percent'), parse_time(weekly.get('at')), 1)
        for r in rounds:
            usage = r.get('weeklyUsage') if isinstance(r.get('weeklyUsage'), dict) else {}
            start_t, ans_t = parse_time(r.get('started')), parse_time(r.get('answered'))
            add_reading(usage.get('atStart'), start_t, 1)
            for k in ('atAnswer', 'atEnd'):
                add_reading(usage.get(k), ans_t, 2)
        if readings:
            newest = max(readings, key=lambda x: (x[0], x[1], x[2]))
            pct, read_at = newest[3], newest[0]
    if pct is not None:
        if read_at is not None and not reset:
            # A past reading with no reset known: said as that, never as the limit being used up now.
            when = dt.datetime.fromtimestamp(read_at, dt.timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
            if pct >= 75:
                out.append(f"warning: This week's limit was read at {dec_text(pct)}% on {when}; no reset time is recorded, "
                           f"so current usage is unknown.")
        elif pct >= 100:
            out.append(f"warning: This week's limit is used up ({dec_text(pct)}%).")
        elif pct >= 90:
            out.append(f"warning: This week's limit is nearly used up ({dec_text(pct)}%).")
        elif pct >= 75:
            out.append(f"warning: This week's limit is running low ({dec_text(pct)}%).")
    if out:
        out.append("warning: Warnings only: Supersteward cannot stop or cap the host's usage or spend.")
    return out


def agent_key(i):
    """An agent's id as its notification gives it (agentId) and as its transcript is named (agent-<agentId>): one agent."""
    i = str(i or '')
    return i[6:] if i.startswith('agent-') else i


def unmatched_agents(r):
    """A round's figures from a notification or by hand with no id: nothing tells whether a transcript holds the same
    agent, so a transcript read beside them could count it twice. An agent outside the session says --source host."""
    return [x for x in r.get('agents') or [] if isinstance(x, dict) and not x.get('id') and x.get('source') != 'host']


def log_agent(r, new):
    """Puts one agent's figures in a round, once: an entry with the same id (agentId or agent-<agentId>) is updated, and
    the same figures under the same name are the same agent. A transcript holds the whole run, so a notification or a hand
    figure never replaces it, and a transcript's figure takes the place of its agent's notification."""
    new = {k: v for k, v in new.items() if v is not None}
    agents = r.setdefault('agents', [])
    old = next((x for x in agents if isinstance(x, dict) and x.get('id') and agent_key(x['id']) == agent_key(new['id'])), None) if new.get('id') else None
    if old is None:
        same = lambda x: all(x.get(k) == new.get(k) for k in ('name', 'tokens', 'minutes'))
        if not new.get('id') and any(isinstance(x, dict) and same(x) for x in agents):
            print(f'"{new["name"]}" is already logged with these figures; kept once (a second pass needs a name that says so, or its own --id)')
            return
        new.setdefault('name', new.get('id'))
        agents.append(new)
        return
    if old.get('source') == 'transcript' and new.get('source') != 'transcript':
        print(f'{new["id"]} was read from its transcript, which holds the whole run; kept that figure')
        new = {k: v for k, v in new.items() if k in ('name', 'model', 'effort', 'work')}
    old.update(new)


def price_on(rows, day):
    """The price that held on a day (YYYY-MM-DD): from its first day, up to but not on its last."""
    return next((r for r in rows or [] if (not r.get('from') or r['from'] <= day) and (not r.get('to') or day < r['to'])), None)


def call_usd(prices, model, u, day):
    """One API call at list price, in dollars, by part (its thinking apart, inside the output, or None where the call gives
    none), or None where prices.json has no price for it (an unknown model, fast mode)."""
    row = price_on(prices.get(model), day)
    if row is None or u['speed'] not in (None, 'standard'):
        return None
    over = row.get('over')
    if over and u['input'] + u['write5m'] + u['write1h'] + u['read'] > over['prompt']:
        row = over
    at = lambda n, k: Decimal(n) * money_dec(row[k]) / Decimal(1000000) * (Decimal('1.1') if u['geo'] == 'us' else 1)
    return {'input': at(u['input'], 'input'), 'write': at(u['write5m'], 'write5m') + at(u['write1h'], 'write1h'), 'read': at(u['read'], 'read'),
            'output': at(u['output'], 'output'), 'thinking': at(u['thinking'], 'output') if u['thinking'] is not None else None}


def thinking_of(u):
    """A call's thinking tokens, which Claude Code's transcripts give inside its output tokens
    (usage.output_tokens_details.thinking_tokens), or None where the call gives no figure that can be true: none, not a
    whole number, below 0, or more than the call's own output. None is unknown, never 0."""
    d = u.get('output_tokens_details')
    t = d.get('thinking_tokens') if isinstance(d, dict) else None
    out = u.get('output_tokens')
    return t if isint(t) and isint(out) and 0 <= t <= out else None


def advisor_calls(u, mid, call, odd):
    """The advisor tool's own calls inside one message: usage.iterations[] entries of type advisor_message, billed at the
    advisor model's price and left out of the top-level usage (platform.claude.com, the advisor tool). Each is keyed by
    message id and index, so it counts once. What can't be read in one goes to odd: the figures are then at least."""
    its = u.get('iterations')
    if its is None:
        return
    if not isinstance(its, list):
        odd.append(call['at'])
        return
    for i, it in enumerate(its):
        if not isinstance(it, dict):
            odd.append(call['at'])
            continue
        if it.get('type') != 'advisor_message':
            continue
        w = it.get('cache_creation')
        model = it.get('model') if isinstance(it.get('model'), str) else ''
        raw = [it.get('input_tokens'), it.get('output_tokens'), it.get('cache_read_input_tokens', 0), it.get('cache_creation_input_tokens', 0),
               (w.get('ephemeral_1h_input_tokens', 0) if isinstance(w, dict) else 0)]
        good = [v if isint(v) and v >= 0 else 0 for v in raw]
        if not model or any(not (isint(v) and v >= 0) for v in raw) or not (w is None or isinstance(w, dict)):
            odd.append(call['at'])
        if not model:
            continue
        inp, out, read, written, h1 = good
        yield f'{mid}#advisor{i}', {**call, 'model': re.sub(r'-\d{8}$', '', model), 'input': inp, 'output': out, 'read': read, 'write1h': h1,
                                    'write5m': max(written - h1, 0), 'thinking': None, 'speed': it.get('speed'), 'effort': None, 'advisor': True}


def read_calls(path, seen, compactions=None, odd=None):
    """The API calls in a Claude Code transcript (a .jsonl), each once. Claude Code writes a message again for every block of
    its answer, with the same usage (an early copy may hold fewer output tokens), so adding up lines counts it two or three
    times over; seen holds the ids other files already counted. compactions, a list, gets the time of each compaction; odd,
    a list, the time of each message with an advisor entry that couldn't be read whole. A file that can't be read raises."""
    calls = {}
    n = lambda v: v if isint(v) and v > 0 else 0
    odd = [] if odd is None else odd
    # Only a regular file: opening a pipe by that name would wait for ever.
    if os.path.exists(path) and not os.path.isfile(path):
        raise OSError(errno.EINVAL, 'not a file')
    with open(path, encoding='utf-8', errors='replace') as f:
        for line in f:
            if compactions is not None and '"compact_boundary"' in line:
                try:
                    x = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(x, dict) and x.get('type') == 'system' and x.get('subtype') == 'compact_boundary' and parse_time(x.get('timestamp')):
                    compactions.append(parse_time(x['timestamp']))
                continue
            if '"usage"' not in line:
                continue
            try:
                x = json.loads(line)
            except json.JSONDecodeError:          # a line still being written
                continue
            m = x.get('message') if isinstance(x, dict) and x.get('type') == 'assistant' else None
            u = m.get('usage') if isinstance(m, dict) else None
            if not isinstance(u, dict) or not isinstance(m.get('id'), str) or m['id'] in seen or m.get('model') == '<synthetic>':
                continue
            w = u.get('cache_creation') if isinstance(u.get('cache_creation'), dict) else {}
            h1 = n(w.get('ephemeral_1h_input_tokens'))
            c = {'model': re.sub(r'-\d{8}$', '', str(m.get('model') or '')), 'at': parse_time(x.get('timestamp')), 'input': n(u.get('input_tokens')),
                 'write1h': h1, 'write5m': max(n(u.get('cache_creation_input_tokens')) - h1, 0), 'read': n(u.get('cache_read_input_tokens')),
                 'output': n(u.get('output_tokens')), 'thinking': thinking_of(u), 'speed': u.get('speed'), 'geo': u.get('inference_geo'),
                 'effort': x.get('effort') if isinstance(x.get('effort'), str) and x['effort'] in EFFORTS else None, 'side': x.get('isSidechain') is True, 'version': x.get('version') if isinstance(x.get('version'), str) else None}
            old = calls.get(m['id'])
            if old is None or c['output'] >= old['output']:
                calls[m['id']] = {**c, 'at': old['at'] if old else c['at']}
            for key, extra in advisor_calls(u, m['id'], calls[m['id']], odd):
                if key not in seen and (key not in calls or extra['output'] >= calls[key]['output']):
                    calls[key] = extra
    return calls


# What made a call miss the prompt cache, as Claude Code's prompt-caching page lists them, in the order they are tried.
CACHE_CAUSES = ('compacted', 'model', 'speed', 'upgrade', 'idle')
AUTO_MODE = ('enabled', 'disabled', 'off')        # /status's Auto mode server row; off: the session isn't in auto mode


def cache_of(calls, compactions):
    """The prompt cache over one conversation's calls. A miss is a call, after the first, that wrote more to the cache than
    it read from it (a normal turn reads the whole conversation and writes only what is new). Its likely cause is what the
    transcript shows changed since the call before: a compaction, the model, the speed (fast mode), Claude Code's version,
    or a gap longer than the cache lasts (an hour once the conversation writes hour-long entries, else five minutes).
    Anything else isn't known, and is left as None, never guessed."""
    cs = sorted((c for c in calls if c['at']), key=lambda c: c['at'])
    if not cs:
        return None
    ttl = 60 if any(c['write1h'] for c in cs) else 5
    misses, causes, last = 0, {}, None
    for prev, c in zip(cs, cs[1:]):
        if c['write5m'] + c['write1h'] <= c['read']:
            continue
        cause = ('compacted' if any(prev['at'] < t <= c['at'] for t in compactions)
                 else 'model' if c['model'] != prev['model']
                 else 'speed' if (c['speed'] or 'standard') != (prev['speed'] or 'standard')
                 else 'upgrade' if c['version'] and prev['version'] and c['version'] != prev['version']
                 else 'idle' if (c['at'] - prev['at']).total_seconds() > ttl * 60 else None)
        misses += 1
        if cause:
            causes[cause] = causes.get(cause, 0) + 1
        last = {'at': iso(c['at']), 'cause': cause}
    return {'misses': misses, 'causes': causes, 'lastMiss': last, 'lastCall': iso(cs[-1]['at']), 'ttl': ttl}


def round_cache(r):
    """A round's prompt cache, over the agents whose transcripts were read: what was read from the cache, written to it and
    sent uncached, the misses and their likely causes, the latest miss, and until when the main session's cache stays warm.
    Agents logged another way are counted as missing; a round with none read has no cache figure (None, never 0%)."""
    agents = [a for a in r.get('agents') or [] if isinstance(a, dict)]
    read = [a for a in agents if isinstance(a.get('usage'), dict) and isinstance(a.get('cache'), dict)]
    if not read:
        return None
    # The advisor's calls are in an agent's usage, but read no cache of the conversation's.
    apart = lambda a, k: (lambda v: v if isint(v) and v > 0 else 0)((a['cache'].get('advisor') if isinstance(a['cache'].get('advisor'), dict) else {}).get(k))
    u = lambda k: sum(max(0, a['usage'][k] - apart(a, k)) for a in read if isint(a['usage'].get(k)))
    causes = {}
    for a in read:
        for k, v in (a['cache']['causes'].items() if isinstance(a['cache'].get('causes'), dict) else ()):
            if k in CACHE_CAUSES and isint(v) and v > 0:
                causes[k] = causes.get(k, 0) + v
    lasts = [(parse_time(a['cache']['lastMiss'].get('at')), a) for a in read
             if isinstance(a['cache'].get('lastMiss'), dict) and parse_time(a['cache']['lastMiss'].get('at'))]
    at, who = max(lasts, key=lambda x: x[0]) if lasts else (None, None)
    cause = who['cache']['lastMiss'].get('cause') if who else None
    warm = [(parse_time(a['cache'].get('lastCall')), a['cache'].get('ttl')) for a in read if str(a.get('id') or '').startswith('session-')]
    warm = [t + dt.timedelta(minutes=ttl) for t, ttl in warm if t and ttl in (5, 60)]
    return {'read': u('read'), 'written': u('write5m') + u('write1h'), 'input': u('input'),
            'misses': sum(a['cache']['misses'] for a in read if isint(a['cache'].get('misses')) and a['cache']['misses'] > 0), 'causes': causes,
            'lastMiss': {'at': iso(at), 'cause': cause if cause in CACHE_CAUSES else None} if who else None,     # never which helper: its name is words from the conversation
            'agents': len(read), 'missing': len(agents) - len(read), 'warmUntil': iso(max(warm)) if warm else None}


def round_thinking(r):
    """A round's thinking tokens, apart from the visible answer, over the agents whose transcripts gave them: the thinking,
    the output of the same calls, how many agents gave it and how many didn't (a notification or a hand figure has no
    thinking in it, nor does an agent read before Supersteward kept it), and how many calls in the agents read didn't give it. None when no agent gave it (never 0).
    A figure that can't be true (edited by hand, say) is left out like a missing one."""
    agents = [a for a in r.get('agents') or [] if isinstance(a, dict)]
    ok = lambda u: (isint(u.get('thinking')) and isint(u.get('thinkingOutput')) and 0 <= u['thinking'] <= u['thinkingOutput'])
    read = [a['usage'] for a in agents if isinstance(a.get('usage'), dict) and ok(a['usage'])]
    if not read:
        return None
    return {'tokens': sum(u['thinking'] for u in read), 'output': sum(u['thinkingOutput'] for u in read), 'agents': len(read),
            'missing': len(agents) - len(read), 'calls': sum(u['thinkingUnknown'] for u in read if isint(u.get('thinkingUnknown')) and u['thinkingUnknown'] > 0)}


def thinking_line(t):
    """A round's thinking in words, for cost show."""
    some = t['missing'] or t['calls']
    gaps = ([f'{t["calls"]} call{"s" if t["calls"] != 1 else ""} didn’t report it'] if t['calls'] else []) + \
           ([f'{t["missing"]} agent{"s" if t["missing"] != 1 else ""} with no thinking figure'] if t['missing'] else [])
    return (f'thinking {"at least " if some else ""}{fmt_tokens(t["tokens"])} of {fmt_tokens(t["output"])} output tokens'
            + (f' ({round(100 * t["tokens"] / t["output"])}%)' if t['output'] else '') + ''.join('; ' + g for g in gaps))


def cache_line(c):
    """A round's prompt cache in words, for cost show."""
    total = c['read'] + c['written'] + c['input']
    return ((f'prompt cache {round(100 * c["read"] / total)}% read from it' if total else 'prompt cache: nothing sent')
            + f', {c["misses"]} miss{"es" if c["misses"] != 1 else ""}')


def transcript_window(costs, r):
    """The round's own time, from its start to the next round's (a session often works on several rounds), or why it has
    none: a round with no start after another, or a next round with no start, has no line between its calls and its
    neighbour's, and reading it anyway would count the same calls in both. Returns (since, until, why not)."""
    rounds = [x for x in costs['rounds'] if isinstance(x, dict)]
    i = rounds.index(r)
    since = parse_time(r.get('started'))
    fix = 'give its start with: supersteward.py cost <folder> start --at <ISO time> --round {}'
    if not since and i > 0:
        return None, None, f'{r.get("round")} has no start time, so its calls can\'t be told from {rounds[i - 1].get("round")}\'s; ' + fix.format(r.get('round'))
    if i + 1 < len(rounds) and not parse_time(rounds[i + 1].get('started')):
        nxt = rounds[i + 1].get('round')
        return None, None, f'{nxt} has no start time, so {r.get("round")}\'s calls can\'t be told from {nxt}\'s; ' + fix.format(nxt)
    after = [t for t in (parse_time(x.get('started')) for x in rounds[i + 1:]) if t]
    return since, min(after) if after else None, ''


AGENT_FILES_MAX = 5000            # agent transcripts read below one folder, and
FOLDER_ENTRIES_MAX = 100000       # the files and folders looked at in it; past either, the figures are at least


def folder_transcripts(folder):
    """The transcripts in a folder: each .jsonl directly in it, and every agent-*.jsonl below it at any depth (an agent run
    by a workflow sits in subagents/workflows/<run>/). A workflow's journal.jsonl is not a conversation, and no link
    leads out of the folder. Returns (files, what was not looked at, in words)."""
    top, root = os.path.normpath(folder), os.path.realpath(folder)
    inside = lambda p: os.path.commonpath([root, os.path.realpath(p)]) == root
    files, missed, seen, agents = [], [], 0, 0
    shut = lambda e: missed.append(f'cannot read {show(e.filename or folder)}: {e.strerror}')
    for at, dirs, names in os.walk(top, onerror=shut):
        dirs.sort()
        seen += len(dirs) + len(names)
        for x in dirs:
            if os.path.islink(os.path.join(at, x)) and not inside(os.path.join(at, x)):
                missed.append(f'{show(os.path.join(at, x))} is a link out of the folder, so it was not followed')
        for x in sorted(names):
            path = os.path.join(at, x)
            if not x.endswith('.jsonl') or x == 'journal.jsonl' or (at != top and not x.startswith('agent-')):
                continue
            if os.path.islink(path) and not inside(path):
                missed.append(f'{show(path)} is a link out of the folder, so it was not read')
                continue
            if agents >= AGENT_FILES_MAX:
                missed.append(f'{show(folder)} holds more than {AGENT_FILES_MAX} transcripts; the rest were not read')
                return files, missed
            agents += 1
            files.append(path)
        if seen > FOLDER_ENTRIES_MAX:
            missed.append(f'{show(folder)} holds more than {FOLDER_ENTRIES_MAX} files and folders; the rest were not looked at')
            break
    return files, missed


def helper_name(path):
    try:
        with open(os.path.splitext(path)[0] + '.meta.json', encoding='utf-8') as f:
            return json.load(f).get('description')
    except (OSError, ValueError, AttributeError):
        return None


def log_transcripts(a, costs, r, quiet=False, work=()):
    """cost transcript: each file's own agent, or the session itself, read from what Claude Code kept of every call.
    Returns how many it logged (None when it couldn't read the round); quiet (build and sync reading without being asked)
    leaves out the files with nothing in the round's time, and says why a round can't be read instead of stopping."""
    if not a.file:
        die('give the transcript: --file <a .jsonl, or a folder of them> (repeat for more)')
    files, missed, short, named = [], [], {}, set()
    for f in a.file:
        if os.path.isdir(f):
            found, gone = folder_transcripts(f)
            files, missed = files + found, missed + gone
            short[hashlib.sha256(os.path.realpath(f).encode()).hexdigest()[:12]] = bool(gone)
        else:
            files.append(f)
            named.add(f)
    # One agent, once: a transcript found in two places is one conversation, read together.
    groups = {}
    for path in files:
        stem = os.path.splitext(os.path.basename(path))[0]
        groups.setdefault(stem if stem.startswith('agent-') else path, []).append(path)
    if (a.name or a.id) and len(groups) != 1:
        die(f'--name and --id are for one transcript, and there are {len(groups)}')
    since, until, why = transcript_window(costs, r)
    if not why and unmatched_agents(r):
        names = ', '.join(f'"{x.get("name")}"' for x in unmatched_agents(r))
        why = (f'{r.get("round")} has figures with no id ({names}), and a transcript may hold the same agents; log them again '
               f'with --id (the agentId a helper\'s result gives), or --source host for one outside this session')
    if why:
        if quiet:
            print(f'warning: time and cost: {r.get("round")}\'s tokens weren\'t read from the transcripts, so nothing counts twice: {why}')
            return None
        die(why)
    prices = read_json(os.path.join(HERE, 'prices.json'), 'prices.json')
    seen, logged, times = set(), 0, task_times(work, costs, r)
    def open_then(t):                 # the one piece being worked on at that time, else none
        on = {i: own for i, s, e, own in times if t and s <= t and (not e or t < e)}
        return next(iter(on)) if len(on) == 1 and all(on.values()) else None
    for why_not in missed:
        print(f'warning: time and cost: {r.get("round")}\'s figures are at least what is shown: {why_not}')
    # What a folder couldn't give is said on the round until a read of that same folder gets it all. Each is kept by a mark
    # made from its path, never the path.
    was = [x for x in r['transcriptsShort'] if isinstance(x, str)] if isinstance(r.get('transcriptsShort'), list) else []
    now = sorted({x for x in was if x not in short} | {x for x, gone in short.items() if gone})
    if now != was:
        logged += 1
        r.pop('transcriptsShort', None)
        if now:
            r['transcriptsShort'] = now
    inside = lambda t: not t or ((not since or t >= since) and (not until or t < until))
    runs = set()                      # the workflows whose agents were logged here
    for paths in groups.values():
        path = paths[0]
        stem = os.path.splitext(os.path.basename(path))[0]
        helper = stem.startswith('agent-')
        ident = a.id or (stem if helper else 'session-' + stem[:8])
        before = next((x for x in r.get('agents') or [] if isinstance(x, dict) and x.get('id') and agent_key(x['id']) == agent_key(ident)), None)
        compactions, odd, every, unread = [], [], {}, []
        for p in paths:
            try:
                for k, c in read_calls(p, seen, compactions, odd).items():
                    if k not in every or c['output'] >= every[k]['output']:
                        every[k] = c
            except OSError as e:
                if p in named and not quiet:
                    die(f'cannot read {show(p)}: {e.strerror}')
                unread.append(p)
                print(f'warning: time and cost: cannot read {show(p)}: {e.strerror}; {r.get("round")}\'s figures are at least what is shown')
        seen |= set(every)
        calls = [c for c in every.values() if inside(c['at'])]
        if not calls:
            # A file that can't be read and was written since the round began is an agent with no figure, never nothing.
            late = [p for p in unread if not since or not os.path.exists(p) or os.path.getmtime(p) >= since.timestamp()]
            if late or (unread and before is not None):
                if before is not None and before.get('tokens') is not None:
                    before['short'] = True
                elif before is None:
                    log_agent(r, {'id': ident, 'name': a.name or (helper_name(path) if helper else None) or ('Helper agent' if helper else 'Main session'),
                                  'source': 'transcript'})
                logged += 1
                continue
            if before is not None and before.get('source') == 'transcript' and before.get('tokens') is None:
                r['agents'].remove(before)          # read now, and it made no calls in this round
                logged += 1
            if not quiet:
                print(f'{stem[:16]}: no calls in {r.get("round")}\'s time; not logged')
            continue
        own = [c for c in calls if not c.get('advisor')] or calls        # the agent's own calls, the advisor's apart
        total = {k: sum(c[k] for c in calls) for k in ('input', 'write5m', 'write1h', 'read', 'output')}
        # Thinking, apart from the visible answer: over the calls that give it, with the output of those same calls, and
        # how many didn't give it. No call giving it leaves no figure.
        told = [c for c in calls if c['thinking'] is not None]
        if told:
            total.update(thinking=sum(c['thinking'] for c in told), thinkingOutput=sum(c['output'] for c in told))
            if len(told) < len(calls):
                total['thinkingUnknown'] = len(calls) - len(told)
        each = [call_usd(prices['models'], c['model'], c, (c['at'] or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc).strftime('%Y-%m-%d')) for c in calls]
        by = {}
        for c in calls:
            by[c['model']] = by.get(c['model'], 0) + c['output'] + c['input'] + c['write5m'] + c['write1h']
        most = max((c['model'] for c in own), key=by.get)          # the agent's model is its own, not the advisor's
        # The model (by its plain name: model_name) and effort of each call, most calls first. The effort is the one Claude Code writes on the answer's own
        # line, which is what it sent; the word inside a tool's input (an Agent call's, say) is never read.
        def count(values):
            values = [v for v in values if v]
            return {v: values.count(v) for v in sorted(set(values), key=lambda v: (-values.count(v), v))}
        models, efforts = count([c['model'] and model_name(c['model']) for c in calls]), count([c['effort'] for c in own])
        spans = [c['at'] for c in calls if c['at']]
        name = a.name
        if helper and not name:
            name = helper_name(path)
        entry = {'id': ident, 'name': name or ('Helper agent' if helper else 'Main session'),
                 'tokens': total['input'] + total['write5m'] + total['write1h'] + total['output'],
                 'minutes': round((max(spans) - min(spans)).total_seconds() / 60, 1) if helper and spans else None,
                 'model': model_name(most), 'effort': a.effort or next((c['effort'] for c in reversed(own) if c['effort']), None),
                 'models': models, 'efforts': {a.effort: len(own)} if a.effort else efforts, 'effortUnknown': 0 if a.effort else len(own) - sum(efforts.values()),
                 'source': 'transcript', 'usage': {'calls': len(own), **total}, 'cache': cache_of([c for c in own if not c.get('advisor')], compactions)}
        advice = [c for c in calls if c.get('advisor')]
        if advice and entry['cache']:     # inside usage, for the tokens and price, but not this conversation's own cache
            entry['cache']['advisor'] = {k: sum(c[k] for c in advice) for k in ('input', 'write5m', 'write1h', 'read')}
        if unread or any(inside(t) for t in odd):
            entry['short'] = True
        bare = sorted({c['model'] for c, v in zip(calls, each) if v is None})
        if bare:
            print(f'{entry["id"]}: no list price here for {", ".join(bare)} (or it ran in fast mode), so its cost is left out')
        else:
            fine = lambda d: money_json(d.quantize(Decimal('0.000001'), rounding=ROUND_HALF_UP))
            thought = [v['thinking'] for v in each if v['thinking'] is not None]
            entry['price'] = {'usd': money_json(sum((v[k] for v in each for k in PARTS), Decimal(0)).quantize(Decimal('0.0001'), rounding=ROUND_HALF_UP)),
                              'parts': {**{k: fine(sum(v[k] for v in each)) for k in PARTS}, **({'thinking': fine(sum(thought))} if thought else {})},
                              'id': sorted(by), 'asOf': prices['asOf']}
        # What each piece of work took of it: the calls made while it was the only one being worked on.
        tied = {}
        for c, v in zip(calls, each):
            i = open_then(c['at'])
            if i:
                t = tied.setdefault(i, {'tokens': 0, 'usd': Decimal(0)})
                t['tokens'] += c['input'] + c['write5m'] + c['write1h'] + c['output']
                t['usd'] += sum(v[k] for k in PARTS) if v else 0
        if tied:
            entry['tasks'] = {i: {'tokens': t['tokens'], **({} if bare else {'usd': money_json(t['usd'].quantize(Decimal('0.0001'), rounding=ROUND_DOWN))})} for i, t in tied.items()}
        if before is not None:
            before.pop('short', None)
            before.pop('tasks', None)
        if before is not None and bare:
            before.pop('price', None)
        if before is not None and not a.name:
            entry['name'] = before.get('name') or entry['name']
        log_agent(r, entry)
        logged += 1
        for p in paths:
            at = os.path.abspath(p).split(os.sep)
            runs |= {at[i + 1] for i, x in enumerate(at[:-2]) if x == 'workflows' and at[i - 1] == 'subagents'}
        print(f'{r.get("round")}, {entry["id"]}: {len(own)} calls, {fmt_tokens(entry["tokens"])} new tokens, {fmt_tokens(total["read"])} read again from the cache'
              + (f', {money_text(entry["price"]["usd"])} at list price' if 'price' in entry else ''))
    # A workflow's own total, logged from its notification, is the same work as the agents just read from its folder.
    if runs:
        rest = [x for x in r['agents'] if isinstance(x, dict) and x.get('id') and x.get('source') not in ('transcript', 'host')]
        for x in [x for x in rest if x['id'] in runs]:
            r['agents'].remove(x)
            rest.remove(x)
            print(f'{x["id"]}: its own total gives way to its agents, read from their transcripts')
        if rest:
            print(f'warning: time and cost: if {", ".join(str(x["id"]) for x in rest)} is a workflow whose agents were just read, it is counted twice; '
                  'log it with --source host only if it ran outside this session')
    return logged


def session_transcripts(d):
    """The transcripts of the Claude Code session this runs from, for build and sync to read without being asked: Claude
    Code sets CLAUDE_CODE_SESSION_ID in its Bash tool's commands and keeps the session under its config folder
    (CLAUDE_CONFIG_DIR, else ~/.claude) as projects/<project>/<session>.jsonl, its helpers' in <session>/subagents. Only a
    session working in this folder (or a folder holding it) is read, so an example built elsewhere keeps none of it.
    Returns (files, why not): what can't be read is said, never passed over."""
    later = ', so log them with: supersteward.py cost ' + show(d) + ' transcript --file <session>.jsonl (or cost agent)'
    sid = os.environ.get('CLAUDE_CODE_SESSION_ID') or ''
    if not sid:
        return [], "this round's tokens weren't read: this didn't run from Claude Code" + later
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', sid):
        return [], "this round's tokens weren't read: Claude Code's session id isn't one to look up" + later
    home = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.join(os.path.expanduser('~'), '.claude')
    projects = os.path.join(home, 'projects')
    found = sorted(os.path.join(projects, x, sid + '.jsonl') for x in (os.listdir(projects) if os.path.isdir(projects) else ())
                   if os.path.isfile(os.path.join(projects, x, sid + '.jsonl')))
    if len(found) != 1:
        return [], ("this round's tokens weren't read: no transcript for this Claude Code session in its config folder" if not found
                    else "this round's tokens weren't read: this Claude Code session's transcript is in more than one project folder") + later
    here, cwds = os.path.realpath(d), set()
    try:
        with open(found[0], encoding='utf-8', errors='replace') as f:
            for line in f:
                if '"cwd"' in line:
                    try:
                        x = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if isinstance(x, dict) and isinstance(x.get('cwd'), str) and x['cwd']:
                        cwds.add(os.path.realpath(x['cwd']))
    except OSError as e:
        return [], f"this round's tokens weren't read: Claude Code's transcript can't be read ({e.strerror})" + later
    if not any(os.path.commonpath([here, c]) == c for c in cwds):
        return [], "this round's tokens weren't read: this Claude Code session works in another folder, not this one's project" + later
    helpers = os.path.join(os.path.dirname(found[0]), sid, 'subagents')
    return [found[0]] + ([helpers] if os.path.isdir(helpers) else []), ''


def cost_auto_transcripts(d, costs):
    """Every round's tokens, asked for or not: build and sync read the session's transcripts into the newest round and the
    one before it (its last calls come after the next round was started), as `cost transcript` does. A figure from a
    transcript is brought up to date and takes the place of its agent's notification (the same agentId); a round that
    can't be read without counting something twice is said and left as it is (log_transcripts)."""
    rounds = [r for r in costs.get('rounds') or [] if isinstance(r, dict)]
    if not rounds:
        return
    files, why = session_transcripts(d)
    if not files:
        print('Time and cost: ' + why + '.')
        return
    a = argparse.Namespace(file=files, name=None, id=None, effort=None)
    logged = [log_transcripts(a, costs, r, quiet=True, work=load_work(d)['items']) for r in rounds[-2:]]
    if any(logged):
        write_json(os.path.join(d, 'costs.json'), costs)
    elif None not in logged:
        print('Time and cost: this Claude Code session made no calls in the last two rounds\' time.')


def cmd_cost(a):
    d = os.path.abspath(a.dir)
    costs = cost_load(d)
    # Budgets are all cost reads from config.json. A problem in a config it can read never stops cost logging (step 0
    # must land); `start` says its budgets weren't checked, and why. A file that isn't JSON still stops it (load_config).
    cfg, cfg_problem = {'budgets': {}}, ''
    if os.path.exists(os.path.join(d, 'config.json')):
        p = Problems()
        cfg = load_config(d, p)
        if p.errors:
            cfg, cfg_problem = {'budgets': {}}, '; '.join(p.errors)
    rid = a.round
    if not rid:
        if a.action == 'start':
            rid = round_id(read_json(os.path.join(d, 'round.json'), 'round.json'))
        elif costs['rounds']:
            rid = costs['rounds'][-1].get('round')
    if a.action == 'show':
        for r in costs['rounds']:
            f = round_figures(r)
            parts = [str(r.get('title') or r.get('round'))]
            if f['prep'] is not None:
                parts.append('prepared ' + fmt_minutes(f['prep'].total_seconds() / 60))
            if f['published'] and f['answered']:
                parts.append('answered after ' + fmt_minutes((f['answered'] - f['published']).total_seconds() / 60))
            if f['agents']:
                parts.append(agents_line(f) + (f', {fmt_minutes(f["minutes"])} agent time' if f['minutes'] is not None else ''))
            if f['listUsd'] is not None:
                parts.append(f'{money_text(f["listUsd"])} at list price' + (f' ({f["listMissing"]} not priced)' if f['listMissing'] else ''))
            if f['u0'] is not None:
                parts.append(f'weekly {f["u0"]:g}%' + (f' → {f["u1"]:g}%' if f['u1'] is not None else '') + (f' ({f["pointsWhy"].replace("the weekly limit", "the limit")})' if f['pointsWhy'] else ''))
            if f['usd'] is not None:
                parts.append(money_text(f['usd']))
            t = round_thinking(r)
            if t:
                parts.append(thinking_line(t))
            c = round_cache(r)
            if c:
                parts.append(cache_line(c))
            if isinstance(r.get('autoMode'), dict) and r['autoMode'].get('server') in AUTO_MODE:
                parts.append('auto mode server ' + {'enabled': 'Enabled', 'disabled': 'Disabled', 'off': 'off (not in auto mode)'}[r['autoMode']['server']])
            if r.get('break'):
                parts.append(f'the usual starts again here: {r["break"]}')
            print(' · '.join(parts))
        if costs['rounds']:        # the page's labels, told apart only here: the names stay on this computer
            for x, kind, n in agent_labels(costs['rounds'][-1]):
                if kind == 'helper':
                    print(f'  Helper {n}: {x.get("name") or x.get("id")}')
        if not costs['rounds']:
            print('No rounds logged yet. Start one with: supersteward.py cost DIR start --usage <weekly %>')
        return
    at = a.at or now_iso()
    if a.at and not parse_time(a.at):
        die(f'--at "{a.at}" is not an ISO time like 2026-12-11T09:30Z')
    if a.action == 'usage':        # this week's limit, shown at the top of Time and cost
        if a.usage is None:
            die('give the weekly limit used, in percent: supersteward.py cost DIR usage --usage 42 [--resets <ISO time>]')
        costs['weekly'] = {'percent': a.usage, 'at': at, **({'resetsAt': a.resets} if a.resets else {})}
        if a.resets and not parse_time(a.resets):
            die(f'--resets "{a.resets}" is not an ISO time')
        write_json(os.path.join(d, 'costs.json'), costs)
        print(f'This week: {a.usage:g}% of the limit used' + (f', resets {a.resets}' if a.resets else '') + '.')
        return
    if not rid:
        die('no round to log against; give --round, or start one with: supersteward.py cost DIR start')
    r = cost_round(costs, rid)
    if a.usage is not None and a.action not in ('start', 'answered'):
        die('--usage goes with start (the weekly limit when the round begins), answered (when the answers arrive) or usage (this week now)')
    if a.action == 'start':
        warns = budget_warnings(d, cfg, costs, a.usage, parse_time(at))
        if cfg_problem:
            warns.insert(0, f"warning: config.json has a problem ({cfg_problem}), so budgets weren't checked. Fix it, then start again to check them.")
        if r is None:
            r = {'round': rid, 'title': a.title or rid, 'started': at, 'agents': []}
            costs['rounds'].append(r)
        else:
            if a.at or not r.get('started'):
                r['started'] = at
                r.pop('startedFrom', None)
            else:
                print(f'{rid} started at {r["started"]}; kept (give --at to change it)')
            if a.title:
                r['title'] = a.title
        if a.usage is not None:
            r.setdefault('weeklyUsage', {})['atStart'] = a.usage
        say_left_for_later(d, costs)
        for w in warns:
            print(w)
    else:
        if r is None:
            die(f'no time and cost entry for {rid}; start it first: supersteward.py cost {a.dir} start --round {rid}')
        if a.work is not None:
            if a.action != 'agent':
                die('--work goes with agent: the piece of work that agent did, whole')
            items = load_work(d)['items']
            if a.work not in task_roots(items):
                die(f'no work called {a.work}; log it first: supersteward.py work {a.dir} add --id {a.work} --title "..."')
            if any(isinstance(x, dict) and x.get('id') == a.work and x.get('status') == 'queued' for x in items):
                die(f'{a.work} hasn’t started (Up next), so no agent has worked on it: mark it first: supersteward.py work '
                    f'{a.dir} update --id {a.work} --status working')
        if a.action == 'agent':
            if not (a.name or a.id):
                die('an agent needs --name (what it did); give --tokens too, unless you could not read them')
            if not a.id and a.source != 'host' and any(isinstance(x, dict) and x.get('source') == 'transcript' for x in r.get('agents') or []):
                die(f'{rid}\'s agents are read from transcripts, and one with no id may be one of them, counted twice: give --id '
                    '(the agentId a helper\'s result gives), or --source host for an agent outside this session')
            log_agent(r, {'id': a.id, 'name': a.name, 'tokens': a.tokens, 'minutes': round(a.minutes, 1) if a.minutes is not None else None,
                          'model': a.model, 'effort': a.effort, 'work': a.work, 'source': (a.source or 'notification') if a.tokens is not None else None})
        elif a.action == 'transcript':
            if not log_transcripts(a, costs, r, work=load_work(d)['items']):
                die('nothing to log from there', 1)
        elif a.action == 'break':
            if a.text is None:
                die('say why the usual starts again, in a few words: --text "Switched to Opus 5.5" (an empty --text takes it back)')
            r['break'] = a.text.strip()
            if not r['break']:
                del r['break']
        elif a.action in ('published', 'answered'):
            # The first time stands (the answer time is when the answers came, not when the work on them ended),
            # unless --at says otherwise.
            if a.at or not r.get(a.action):
                r[a.action] = at
            else:
                print(f'{rid} {a.action} at {r[a.action]}; kept (give --at to change it)')
            if a.action == 'answered' and a.usage is not None:
                r.setdefault('weeklyUsage', {})['atAnswer'] = a.usage
        elif a.action == 'note':
            r['notes'] = a.text or ''
        elif a.action == 'auto-mode':
            if not a.server:
                die('give what /status says on its Auto mode server row: --server enabled, disabled, or off when the session isn\'t in auto mode')
            r['autoMode'] = {'server': a.server, 'at': at}
    if a.usd is not None:
        r['usd'] = money_json(cents(a.usd))
    write_json(os.path.join(d, 'costs.json'), costs)
    f = round_figures(r)
    print(f'{rid}: {agents_line(f)}'
          + (f', weekly {f["u0"]:g}%' if f['u0'] is not None else '') + (f' → {f["u1"]:g}%' if f['u1'] is not None else ''))


# ---------------------------------------------------------------- work: who is doing what, where, and its git state

def git(args, cwd, timeout=20):
    try:
        out = subprocess.run(['git'] + args, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out.stdout.strip() if out.returncode == 0 else None


def repo_name(root):
    """owner/repo from the origin remote, with any user name or token in the address dropped; host/owner/repo off GitHub."""
    url = git(['remote', 'get-url', 'origin'], root)
    if not url or url.startswith(('file:', '/', '.', '~')) or re.match(r'^[A-Za-z]:[\\/]', url):
        return None, None                 # a remote on this computer: its path never goes on the page
    m = re.match(r'^(?:[a-z][a-z0-9+.-]*://)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?/*$', url)
    if not m:
        return None, None
    host, path = m.group(1).lower(), m.group(2)
    if host.endswith('github.com'):
        return path, 'GitHub'
    return f'{host}/{path}', host


def repo_web(root, cfg=None):
    """Where the repository's files open in a browser: {web, kind} for GitHub, GitLab or Bitbucket, from config.json's
    repo or the origin remote; None for anything else (a remote on this computer, an unknown host)."""
    rc = (cfg or {}).get('repo')
    if rc:
        web = rc['url'].rstrip('/')
        web = web[:-4] if web.endswith('.git') else web
        host = urlparse(web).netloc.lower()
    else:
        name, kind = repo_name(root) if root else (None, None)
        if not name:
            return None
        web = f'https://github.com/{name}' if kind == 'GitHub' else f'https://{name}'
        host = urlparse(web).netloc.lower()
    kind = 'github' if host.endswith('github.com') else 'gitlab' if 'gitlab' in host else 'bitbucket' if 'bitbucket' in host else None
    return {'web': web, 'kind': kind, 'branch': (rc or {}).get('branch')} if kind else None


def blob_url(repo, ref, path, line=None, end=None):
    """The address of one file at one branch or commit, at its line when there is one."""
    if not repo or not ref:
        return None
    r, f = quote(ref, safe='/'), quote(path, safe='/')
    if repo['kind'] == 'github':
        return f'{repo["web"]}/blob/{r}/{f}' + (f'#L{line}' + (f'-L{end}' if end else '') if line else '')
    if repo['kind'] == 'gitlab':
        return f'{repo["web"]}/-/blob/{r}/{f}' + (f'#L{line}' + (f'-{end}' if end else '') if line else '')
    if repo['kind'] == 'bitbucket':
        return f'{repo["web"]}/src/{r}/{f}' + (f'#lines-{line}' + (f':{end}' if end else '') if line else '')
    return None


def remote_tree(root, ref, cache):
    """The commit the remote holds for ref (a branch, or a commit some remote branch contains) and the files in it,
    as (sha, set of paths); (None, None) when the remote doesn't have it. Read once per ref."""
    if not root or not ref:
        return None, None
    if ref not in cache:
        if re.fullmatch(r'[0-9a-f]{7,40}', ref):
            sha = git(['rev-parse', '--verify', '--quiet', ref + '^{commit}'], root) if git(['branch', '-r', '--contains', ref], root) else None
        else:
            sha = git(['rev-parse', '--verify', '--quiet', f'refs/remotes/origin/{ref}^{{commit}}'], root)
        listing = git(['ls-tree', '-r', '-z', '--name-only', sha], root, timeout=60) if sha else None
        cache[ref] = (sha, set(listing.split('\0')) if listing is not None else None)
    return cache[ref]


def resolve_code(e, root, repo, ref, pushed=None, cache=None):
    """A code entry with its address on the host, pinned to the commit the remote holds for ref, when the file is in
    it; else marked as only on this computer (when it's here). Without a repository here, pushed (the last git refresh
    of the work it belongs to) says, else the address is trusted."""
    out = {k: e[k] for k in ('path', 'line', 'end', 'label') if e.get(k)}
    if not repo or not ref:
        return out
    if root:
        sha, files = remote_tree(root, ref, {} if cache is None else cache)
        if sha and files is not None and e['path'] in files:
            out['url'] = blob_url(repo, sha, e['path'], e.get('line'), e.get('end'))
        elif os.path.exists(os.path.join(root, e['path'])) or git(['cat-file', '-e', f'{ref}:{e["path"]}'], root) is not None:
            out['local'] = True
        return out
    if pushed is False:
        out['local'] = True
    else:
        out['url'] = blob_url(repo, ref, e['path'], e.get('line'), e.get('end'))
    return out


def default_base(root):
    head = git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], root)
    return head.split('/', 1)[1] if head and '/' in head else 'main'


FILE_KINDS = ('added', 'modified', 'deleted', 'renamed')
# git's letters for how a file changed (diff --name-status): a copy is a new file, a type change a modified one.
FILE_KIND = {'A': 'added', 'C': 'added', 'M': 'modified', 'T': 'modified', 'D': 'deleted', 'R': 'renamed'}


def name_status(out):
    """git diff --name-status -z, as {path: (kind, path it came from)}: a rename or copy names its old path, then its new.
    A letter git may add later is left unnamed, never guessed."""
    toks, kinds, i = out.split('\0'), {}, 0
    while i < len(toks):
        code = toks[i][:1]
        if not code:
            i += 1
            continue
        if code in 'RC' and i + 2 < len(toks):
            kinds[toks[i + 2]] = (FILE_KIND[code], toks[i + 1] if code == 'R' else None)
            i += 3
        elif i + 1 < len(toks):
            kinds[toks[i + 1]] = (FILE_KIND.get(code), None)
            i += 2
        else:
            i += 1
    return kinds


def uncommitted(folder, own=None):
    """How many uncommitted changes git sees in a work's folder, or None when git can't tell. The Supersteward folder
    (its records change with every work command) and other worktrees nested in the checkout are left out: neither is
    the work's own change. A Supersteward folder that is the checkout itself can't be told apart, so it still counts."""
    top = git(['rev-parse', '--show-toplevel'], folder)
    if not top:
        return None
    real = os.path.realpath(top)
    listed = git(['worktree', 'list', '--porcelain'], top) or ''
    skip = []
    for path in [own] + [ln[len('worktree '):] for ln in listed.splitlines() if ln.startswith('worktree ')]:
        rp = os.path.realpath(path) if path else None
        if rp and rp.startswith(real + os.sep):
            skip.append(':(exclude,literal)' + os.path.relpath(rp, real).replace(os.sep, '/'))
    status = git(['status', '--porcelain', '--', '.', *skip], top)
    return len([ln for ln in status.splitlines() if ln.strip()]) if status is not None else None


def git_state(root, g, use_github=True, own=None):
    """What git says about a piece of work's branch and folder, in plain fields the page turns into words.
    own: the Supersteward folder, left out of the folder's uncommitted changes."""
    g = {k: v for k, v in (g or {}).items() if k in ('branch', 'worktree', 'base', 'pr', 'hadCommits', 'changes')}
    g['repo'], g['host'] = repo_name(root)
    base = g.get('base') or default_base(root)
    g['base'] = base
    branch = g.get('branch')
    wt = g.get('worktree')
    if wt:
        full = os.path.normpath(wt if os.path.isabs(wt) else os.path.join(root, wt))
        g['worktree'] = os.path.relpath(full, root)          # relative to the repository, never an absolute path
        if os.path.isdir(full):
            g['folder'] = 'here'
            b = git(['rev-parse', '--abbrev-ref', 'HEAD'], full)
            if b and b != 'HEAD':
                branch = b
            g['dirty'] = uncommitted(full, own)
        else:
            g['folder'] = 'gone'
    if not branch:
        return g
    g['branch'] = branch
    head = git(['rev-parse', '--verify', '--quiet', f'refs/heads/{branch}'], root)
    g['exists'] = bool(head)
    if head:
        g['head'] = head
        up = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', f'{branch}@{{upstream}}'], root)
        g['upstream'] = up
        if up:
            counts = (git(['rev-list', '--left-right', '--count', f'{branch}...{up}'], root) or '0 0').split()
            g['ahead'], g['behind'] = int(counts[0]), int(counts[1])
        else:
            g['ahead'], g['behind'] = int(git(['rev-list', '--count', branch, '--not', '--remotes'], root) or 0), 0
        g['pushed'] = bool(up) and g['ahead'] == 0
        base_ref = f'origin/{base}' if git(['rev-parse', '--verify', '--quiet', f'refs/remotes/origin/{base}'], root) else base
        base_head = git(['rev-parse', '--verify', '--quiet', base_ref], root)
        new = git(['rev-list', '--count', f'{base_ref}..{branch}'], root) if base_head else None
        g['newCommits'] = int(new) if new is not None else None
        # A branch with nothing new is merged only if it once had commits of its own: seen by an earlier refresh, or
        # in its reflog. A fresh branch the base has moved past is not merged, just new.
        log = git(['reflog', 'show', '--format=%gs', f'refs/heads/{branch}'], root) or ''
        own = any(ln.startswith(('commit', 'merge', 'cherry-pick', 'rebase', 'pull', 'revert')) for ln in log.splitlines())
        g['hadCommits'] = bool(g.get('hadCommits') or own or (g['newCommits'] or 0) > 0)
        g['merged'] = bool(base_head) and g['newCommits'] == 0 and head != base_head and g['hadCommits']
        g['lastCommit'] = git(['log', '-1', '--format=%cI', branch], root)
        if base_head and g['newCommits']:
            # NUL-separated, so renames keep their whole new path and odd file names arrive unquoted.
            toks = (git(['diff', '--numstat', '-z', '-M', f'{base_ref}...{branch}'], root) or '').split('\0')
            kinds = name_status(git(['diff', '--name-status', '-z', '-M', f'{base_ref}...{branch}'], root) or '')
            gone = {path for path, (kind, _) in kinds.items() if kind == 'deleted'}
            files, i = [], 0
            while i < len(toks):
                parts = toks[i].split('\t')
                if len(parts) < 3:
                    i += 1
                    continue
                path = parts[2]
                if path == '' and i + 2 < len(toks):     # a rename or copy: the old path, then the new one
                    path, i = toks[i + 2], i + 3
                else:
                    i += 1
                if path:
                    kind, was = kinds.get(path, (None, None))
                    files.append({'path': path, 'added': int(parts[0]) if parts[0].isdigit() else None,
                                  'removed': int(parts[1]) if parts[1].isdigit() else None, **({'gone': True} if path in gone else {}),
                                  **({'status': kind} if kind else {}), **({'from': was} if was else {})})
            if files:
                g['changes'] = {'files': len(files), 'added': sum(f['added'] or 0 for f in files),
                                'removed': sum(f['removed'] or 0 for f in files), 'list': files[:40]}
                # How many of each kind, over every file (the list keeps the first 40); only when git named every one.
                if all(f.get('status') for f in files):
                    g['changes']['statuses'] = {k: sum(f['status'] == k for f in files) for k in FILE_KINDS}
    if use_github and g.get('host') == 'GitHub' and shutil.which('gh'):
        try:
            out = subprocess.run(['gh', 'pr', 'list', '--head', branch, '--state', 'all', '--limit', '1', '--json', 'number,state,url'],
                                 cwd=root, capture_output=True, text=True, timeout=20)
            prs = json.loads(out.stdout) if out.returncode == 0 and out.stdout.strip() else []
            if prs:
                g['pr'] = {'number': prs[0].get('number'), 'state': prs[0].get('state'), 'url': prs[0].get('url')}
        except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
            pass
    g['checked'] = now_iso()
    return g


# A Claude model as Claude Code, Bedrock (its ids, and the inference profiles named after a model, as an ARN) and Vertex
# spell it, whole: claude-opus-5-5, claude-opus-4-5@20251101, us.anthropic.claude-sonnet-4-5-20250929-v1:0; or its plain name.
FAMILIES = '(opus|sonnet|haiku|fable|mythos|instant)'
MODEL_ID = re.compile(r'(?:arn:aws[a-z-]*:bedrock:[a-z0-9-]*:\d*:(?:foundation-model|inference-profile)/)?(?:(?:[a-z]{2,6}\.)?anthropic\.|publishers/anthropic/models/)?'
                      rf'claude-(?:{FAMILIES}-(\d{{1,2}})(?:-(\d{{1,2}}))?|(\d{{1,2}})(?:-(\d{{1,2}}))?-{FAMILIES})'
                      r'(?:[-@]\d{8})?(?:-v\d{1,2}(?::\d{1,2})?)?(?:\[1m\])?')
MODEL_PLAIN = re.compile(rf'(?:claude )?{FAMILIES} (\d{{1,2}}(?:\.\d{{1,2}})?)', re.I)


def model_name(m):
    """A model by its plain Claude name (Opus 5.5), or "Other model": all of it must be a spelling this knows. Anything
    else may be a path on this computer, or an address with an account number in it, and none of that is kept or published."""
    text = str(m or '').strip()
    x = MODEL_ID.fullmatch(text)
    if x:
        family, major, minor = (x.group(1), x.group(2), x.group(3)) if x.group(1) else (x.group(6), x.group(4), x.group(5))
        return f'{family.capitalize()} {major}' + (f'.{minor}' if minor else '')
    x = MODEL_PLAIN.fullmatch(text)
    return f'{x.group(1).capitalize()} {x.group(2)}' if x else 'Other model'


def friendly_model(m):
    """claude-opus-5-5 → Opus 5.5. A piece of work's model is typed in, and may be another company's: that stays as given,
    but never a path, or an address or number that could name an account."""
    known = model_name(m) if m else m
    if known != 'Other model':
        return known
    if re.search(r'[/\\:]|\d{9}', str(m)):
        return known
    mm = re.match(r'^claude-([a-z]+)-(\d+)(?:-(\d+))?', str(m or ''))
    return f'{mm.group(1).capitalize()} {mm.group(2)}' + (f'.{mm.group(3)}' if mm.group(3) else '') if mm else m


def claims_verified(ev):
    """Whether recorded evidence says Verified: the state, or a plain phrase that starts with the word."""
    if isinstance(ev, dict):
        return ev.get('state') == 'verified'
    return isinstance(ev, str) and bool(re.match(r'[\W_]*verified\b', unicodedata.normalize('NFKC', ev), re.I))


def cmd_work(a):
    d = os.path.abspath(a.dir)
    data = load_work(d)
    items = data['items']
    if a.action == 'show':
        for x in [x for x in items if x.get('status') != 'queued']:
            g = x.get('git') or {}
            who = x.get('who') or {}
            bits = [f'[{x.get("status")}] {x.get("title")} ({x.get("id")})', f'{who.get("kind") or "?"} {who.get("name") or ""}'.strip()]
            if x.get('model') or x.get('effort'):
                bits.append(' '.join(str(v) for v in (x.get('model'), x.get('effort') and f'{x["effort"]} effort') if v))
            if g.get('branch'):
                bits.append(f'branch {g["branch"]}' + (f', {g["ahead"]} not pushed' if g.get('ahead') else '') + (f', {g["dirty"]} uncommitted' if g.get('dirty') else '')
                            + (f', PR #{g["pr"]["number"]} {g["pr"]["state"].lower()}' if g.get('pr') else '') + (', merged' if g.get('merged') else ''))
            print(' · '.join(bits))
        queued, titles = up_next(items), {x.get('id'): x.get('title') for x in items}
        if queued:
            print('Up next, in order:')
            for n, x in enumerate(queued, 1):
                print(f'  {n}. {x["title"]} ({x["id"]})' + (f', waits for {titles[x["after"]]}' if x.get('after') else ''))
        if not items:
            print('No work logged yet. Add some with: supersteward.py work DIR add --id <id> --title "<what it is>" ...')
        return
    root = git(['rev-parse', '--show-toplevel'], d)
    if a.action == 'refresh':
        if not root:
            die(f'{d} is not inside a git repository, so there is no git state to read')
        done = 0
        for x in items:
            if (not a.id or x.get('id') == a.id) and ((x.get('git') or {}).get('branch') or (x.get('git') or {}).get('worktree')):
                x['git'] = git_state(root, x.get('git'), not a.no_github, d)
                done += 1
        if a.id and not done:
            die(f'no work called {a.id} with a branch or folder to read')
        save_work(d, data)
        print(f'Read the git state of {done} piece{"s" if done != 1 else ""} of work.')
        return
    if not a.id:
        die('give the work an --id (letters, digits, - and _)')
    x = next((i for i in items if i.get('id') == a.id), None)
    if a.action == 'remove':
        if x is None:
            die(f'no work called {a.id}')
        items.remove(x)
        freed = [i.get('id') for i in items if i.get('parent') == a.id]
        for i in items:
            if i.get('parent') == a.id:
                del i['parent']
        went = stop_waiting(items, a.id)
        save_work(d, data)
        print(f'Removed {a.id}.' + (f' Its helpers stand on their own now: {", ".join(freed)}.' if freed else '') + went)
        return
    if a.action == 'add':
        if x is not None:
            die(f'{a.id} is already logged; change it with: supersteward.py work {a.dir} update --id {a.id} ...')
        if not ID.match(a.id) or not a.title:
            die('a new piece of work needs an --id (letters, digits, - and _) and a --title in plain words')
        x = {'id': a.id, 'title': a.title, 'status': a.status or 'working'}
        if x['status'] != 'queued':
            started_now(d, x, a.round)
        items.append(x)
    elif x is None:
        die(f'no work called {a.id}; add it first: supersteward.py work {a.dir} add --id {a.id} --title "..."')
    status = a.status or x['status']
    was = {k: x.get(k) for k in ('status', 'ended', 'updated', 'phase')}     # before this change, for when it was worked on (below)
    if a.expect is not None and (status in ('done', 'dropped') or (a.action != 'add' and was['status'] in ('done', 'dropped'))):
        die('--expect says how long it should take, before the work is finished: a plan made afterwards is no plan. Nothing was changed.')
    if a.expect is not None and not planned(round(a.expect, 1)):
        die('--expect is the minutes it should take, a tenth of a minute at least. Nothing was changed.')
    if a.parent:
        if a.parent == a.id:
            die('--parent is the piece of work that started this one, not itself. Nothing was changed.')
        par = next((i for i in items if i.get('id') == a.parent), None)
        if par is None:
            die(f'no work called {a.parent} to sit under; log it first. Nothing was changed.')
        if par.get('parent'):
            die(f'{a.parent} is itself a helper of {par["parent"]}: give that as the parent, one level deep. Nothing was changed.')
        if any(i.get('parent') == a.id for i in items):
            die(f'{a.id} has helpers of its own, so it stays at the top. Nothing was changed.')
        if par.get('status') == 'queued':
            die(f'{a.parent} hasn’t started (Up next), so nothing sits under it yet. Nothing was changed.')
    if status == 'queued' and a.action != 'add' and was['status'] != 'queued' and x.get('started'):
        die(f'{a.id} has started, and Up next is for work that hasn’t. Nothing was changed.')
    if status != 'queued' and (a.waits_for or a.order is not None):
        die('--waits-for and --order place a task in Up next: give them with --status queued. Nothing was changed.')
    if a.order is not None and a.order < 1:
        die('--order is the place in Up next, 1 for first. Nothing was changed.')
    if a.waits_for:
        by = {i.get('id'): i for i in items}
        on = by.get(a.waits_for)
        if a.waits_for == a.id:
            die('--waits-for is the task it waits for, not itself. Nothing was changed.')
        if on is None:
            die(f'no work called {a.waits_for} to wait for; log it first. Nothing was changed.')
        if on.get('status') in OVER:
            die(f'{a.waits_for} is already {on["status"]}, so there is nothing to wait for. Nothing was changed.')
        if waits_in_circle(by, a.id, a.waits_for):
            die(f'{a.waits_for} waits for {a.id} already: that would be a circle. Nothing was changed.')
    if status == 'dropped' and not (a.reason or '').strip() and not (x.get('status') == 'dropped' and x.get('reason')):
        die('dropped work says why, in a few words: --reason "Too slow on older phones". Nothing was changed.')
    if a.reason is not None and status != 'dropped':
        die('--reason says why work was dropped: give it with --status dropped. Nothing was changed.')
    if any(v is not None for v in (a.before, a.after, a.before_alt, a.after_alt)):
        shown = dict(x['show']) if isinstance(x.get('show'), dict) else {}
        for key, says in SHOW_ALT.items():
            val = getattr(a, key)
            if val is not None:              # another picture: what the last one showed goes with it
                shown.pop(key, None)
                shown.pop(says, None)
            if val:
                shown[key] = val
        if shown and not shown.get('after'):
            if a.before:
                die('--before goes with --after: what it looks like now. Nothing was changed.')
            shown = {}                       # after taken away: there is nothing to compare before with
        for key, val in (('before', a.before_alt), ('after', a.after_alt)):
            if val and key not in shown:
                die(f'--{key}-alt says what --{key} shows, and this piece has none. Nothing was changed.')
            if val:
                shown[SHOW_ALT[key]] = val
            elif val == '':
                shown.pop(SHOW_ALT[key], None)
        if shown:
            need_tools('ffmpeg', 'ffprobe')
            p = Problems()
            work_media(d, {'id': a.id, 'show': shown}, load_config(d, p), p)
            if p.errors:
                die('; '.join(p.errors) + '. Nothing was changed.')
            x['show'] = shown
        else:
            x.pop('show', None)
    if a.title:
        x['title'] = a.title
    if a.waits_for:
        x['after'] = a.waits_for
    elif a.waits_for == '' or status != 'queued':
        x.pop('after', None)
    if a.order is not None:                          # its place among Up next: the list's own order is the order
        items.remove(x)
        queued = [i for i in items if i.get('status') == 'queued']
        at = items.index(queued[a.order - 1]) if a.order <= len(queued) else items.index(queued[-1]) + 1 if queued else len(items)
        items.insert(at, x)
    # One that leaves Up next begins here: its clock, and the round under way. One dropped unstarted never began.
    # Dropped from there, it still has no start and no stretch; an older record without a start keeps no `worked` either.
    unstarted = was['status'] == 'queued' or (was['status'] == 'dropped' and not x.get('started') and x.get('worked') == [])
    fresh = a.action == 'add' or unstarted
    if a.action != 'add' and unstarted and status not in ('queued', 'dropped'):
        started_now(d, x, a.round)
    if a.parent:
        x['parent'] = a.parent
    elif a.parent == '':
        x.pop('parent', None)
    # The stretches it was worked on, so the time it waited or was closed is never read as its own (task_times).
    on = was['status'] in NOW_STATUS
    if status == 'queued':
        pass
    elif not fresh and on != (status in NOW_STATUS):
        spans = x.setdefault('worked', [] if on else [[x.get('started'), was['ended'] or was['updated']]])
        if on:
            spans.append([x.pop('resumed', None) or x.get('started'), now_iso()])
        else:
            x['resumed'] = now_iso()
    elif fresh and status not in NOW_STATUS:
        x['worked'] = []                             # logged as waiting, say: not worked on until it is
    if status in ('done', 'dropped'):                # when it finished: kept through later edits, the page's "Finished".
        if a.action == 'add' or x.get('status') != status:  # Only a change of status is a finish: a record finished
            x['ended'] = now_iso()                    # before `ended` existed stays without it, never dated by an edit.
    else:
        x.pop('ended', None)
    x['status'] = status
    if status != 'dropped':
        x.pop('reason', None)
    elif (a.reason or '').strip():
        x['reason'] = a.reason.strip()
    who = dict(x.get('who') or {})
    for key, val in (('kind', a.kind), ('name', a.name), ('agent', a.agent)):
        if val:
            who[key] = val
    if who:
        x['who'] = who
    for key, val in (('model', friendly_model(a.model) if a.model else None), ('effort', a.effort), ('round', a.round), ('note', a.note),
                     ('summary', a.summary), ('next', a.next)):
        if val is not None:
            x[key] = val
    # Quality, from real runs only: checks run and passed, review findings found and fixed, times reopened after approval.
    # Beside the count, in plain words: what ran, where, at which revision and when, what it didn't cover, and a link.
    # A new run (--checks-run) is one whole set, given in one command: nothing of the last run carries over (B13).
    words = {k: getattr(a, 'checks_' + k) for k in ('what', 'where', 'rev', 'at', 'skipped', 'url', 'why')}
    if a.checks_passed is not None and a.checks_run is None:
        die('--checks-passed belongs to a run: give it with --checks-run (how many ran), --checks-what and --checks-where. '
            'Nothing was changed.')
    if a.checks_run is not None:
        missing = [f for f, v in (('--checks-passed', a.checks_passed), ('--checks-what', words['what']), ('--checks-where', words['where']))
                   if v is None or (isinstance(v, str) and not v.strip())]
        if missing:
            die(f'a new run says what it found, what ran and where, in the same command: add {", ".join(missing)}. Nothing from '
                'the last run carries over. Nothing was changed.')
        ck = {'run': a.checks_run, 'passed': a.checks_passed}
        ck.update({k: v.strip() for k, v in words.items() if v is not None and v.strip()})
        ck.setdefault('at', now_iso())       # when it ran, unless --checks-at says
        # Verified, written about the last run ("All checks passed at abc1234"), would read as if it were about this
        # one: a new run says again what the work rests on, in the same command.
        if a.evidence is None and a.evidence_how is None and claims_verified(x.get('evidence')):
            die('a new run: say again what the work rests on, in the same command (--evidence verified, inferred or '
                'unverified, with --evidence-how). The Verified recorded now was written about the last run. Nothing was changed.')
    elif any(v is not None for v in words.values()):
        if not isinstance(x.get('checks'), dict):
            die('no checks are recorded for this work yet: give a run with --checks-run, --checks-passed, --checks-what and '
                '--checks-where. Nothing was changed.')
        ck = dict(x['checks'])               # words about the run already recorded
        for k, v in words.items():
            if v is not None:
                if v.strip():
                    ck[k] = v.strip()
                elif k in ('what', 'where'):
                    die(f'--checks-{k} stays with a recorded run: a count means something only beside what ran and where. '
                        'Give a new value, or record a new run (--checks-run with --checks-passed, --checks-what and '
                        '--checks-where). Nothing was changed.')
                else:
                    ck.pop(k, None)          # an empty value takes the field away (a link, a revision, a time, what was skipped)
    else:
        ck = None
    if ck is not None:
        p = Problems()
        check_checks(ck, f'work "{a.id}"', p)
        if p.errors:
            die('; '.join(p.errors) + '. Nothing was changed.')
    # What the work rests on: verified (you ran, measured or filmed it), inferred (reasoned, not run) or unverified.
    # Verified always says how, in the same command; a new state never inherits the old one's how.
    ev = None
    if a.evidence is not None or a.evidence_how is not None:
        old = x.get('evidence') if isinstance(x.get('evidence'), dict) else {}
        if a.evidence is None and not old.get('state'):
            die('give --evidence verified, inferred or unverified with --evidence-how. Nothing was changed.')
        if a.evidence == 'verified' and not (a.evidence_how or '').strip():
            die('--evidence verified needs --evidence-how in the same command: what you ran, measured or filmed, in a few words '
                '(an earlier how is not carried over). Nothing was changed.')
        state = a.evidence or old['state']
        how = a.evidence_how if a.evidence_how is not None else (old.get('how', '') if state == old.get('state') else '')
        p = Problems()
        kept = {'where': old['where']} if a.evidence_how is None and state == old.get('state') and old.get('where') else {}
        ev = parse_evidence({'state': state, 'how': how, **kept}, f'work "{a.id}"', p)
        if p.errors:
            die('; '.join(p.errors) + '. Nothing was changed.')
    if ck is not None:
        x['checks'] = ck
    if ev is not None:
        x['evidence'] = ev
    if a.found is not None or a.fixed is not None:
        fd = dict(x.get('findings') or {})
        if a.found is not None:
            fd['found'] = a.found
        if a.fixed is not None:
            fd['fixed'] = a.fixed
        if not isinstance(fd.get('found'), int) or not 0 <= fd.get('fixed', 0) <= fd['found']:
            die('review findings need --found, and --fixed no more than found')
        fd.setdefault('fixed', 0)
        x['findings'] = fd
    if a.reopened is not None:
        x['reopened'] = max(0, a.reopened)
    # What it is doing now, only while it is in progress or being checked: a new phase starts its clock and drops the
    # last one's step; once it stops (or the phase is given empty), nothing is said about now.
    if a.phase and status not in NOW_STATUS:
        die('--phase says what work in progress or being checked is doing now: give it with --status working or review. '
            'Nothing was changed.')
    # A step belongs to the phase it will stand under (an empty --phase takes the phase off), and keeps the rule the
    # build keeps: refused here, so a record the build would stop on is never written.
    if a.step is not None and a.step.strip() and not (a.phase if a.phase is not None else x.get('phase')):
        die('--step is the step of a phase: give it with --phase. Nothing was changed.')
    if a.step is not None and a.step.strip():
        p = Problems()
        check_now({'step': a.step.strip()}, f'work "{a.id}"', p)
        if p.errors:
            die('; '.join(p.errors) + '. Nothing was changed.')
        kinds = sorted({kind for kind, _ in leaks_in(a.step.strip(), allowed_paths(d))})
        if kinds:
            die(f'--step holds {" and ".join(kinds)}, and whoever the page is shared with could read it: write it without (a path: '
                'from the repository\'s folder, or in config.json "allowPaths" if it is fine to show). Nothing was changed.')
    # How the step that ends with this command went. Checked before anything changes, and refused below when no step ends.
    went = {}
    if a.ended_ran is not None or a.ended_out is not None:
        if not a.ended:
            die('--ended-ran and --ended-out say what a step that ended ran and gave back: give them with --ended ok or failed. Nothing was changed.')
        went = {k: v for k, v in (('ran', a.ended_ran), ('out', a.ended_out)) if v is not None}
        went = {k: v.replace('\r\n', '\n').strip('\n').rstrip() if k == 'out' else v.strip() for k, v in went.items()}
    if a.ended:
        went = {'ok': a.ended == 'ok', **went}
        wrong = how_it_ended(went)
        if wrong:
            die((f'--ended-ran is one plain line of at most {STEP_MAX} characters, without colour codes' if wrong == 'ran' else
                 f'--ended-out is the lines that matter, as plain text without colour codes: at most {OUT_LINES} lines and {OUT_MAX} characters')
                + '. Nothing was changed.')
        kinds = sorted({kind for k in ('ran', 'out') if k in went for kind, _ in leaks_in(went[k], allowed_paths(d))})
        if kinds:
            die(f'--ended-ran or --ended-out holds {" and ".join(kinds)}, and whoever the page is shared with could read it: write it '
                'without. Nothing was changed.')
    on_now = (x.get('phase'), x.get('step'))        # the step under way before this change
    if a.phase is not None and a.phase != x.get('phase'):
        for k in ('phase', 'step', 'since'):
            x.pop(k, None)
        if a.phase:
            x['phase'], x['since'] = a.phase, now_iso()
    if a.step is not None:
        if a.step.strip():
            x['step'] = a.step.strip()
        else:
            x.pop('step', None)
    if status not in NOW_STATUS:
        for k in ('phase', 'step', 'since'):
            x.pop(k, None)
    # The stretches it was being checked, kept the same way, for where a round's time went (round_time): the status review
    # or the phase checking. One already under way in a record that didn't keep since when stays unknown.
    checked = lambda st, ph: st == 'review' or (st in NOW_STATUS and ph == 'checking')
    before, after = a.action != 'add' and checked(was['status'], was['phase']), checked(status, x.get('phase'))
    if after and not before:
        x['checkingSince'] = now_iso()
    elif before and not after and x.get('checkingSince'):
        x.setdefault('checking', []).append([x.pop('checkingSince'), now_iso()])
    # What it just did: a step that ends joins its history, the newest last. The same step said again is still under
    # way, so its clock runs on. Finished or dropped work keeps none: its summary tells what came of it.
    if (x.get('phase'), x.get('step')) != on_now:
        # One the page may not show is left out, so replacing it is enough to put the record right.
        if on_now[0] in WORK_PHASES and on_now[1] and not leaks_in(str(on_now[1]), allowed_paths(d)):
            if not isinstance(x.get('steps', []), list):
                die(f'"steps" of {a.id} in work.json isn’t a list; put it right first. Nothing was changed.')
            x['steps'] = (x.get('steps', []) + [{**ended_step(*on_now, x.get('stepAt')), **went}])[-STEPS_MAX:]
            went = {}
        x.pop('stepAt', None)
        if x.get('step'):
            x['stepAt'] = step_clock()
    if went or (a.ended and (a.clear_steps or status in OVER)):
        die('--ended says how the step under way ended, and no step that is kept ends with this command: give it with the next --step '
            'or --phase, or with --status waiting or stuck. Nothing was changed.')
    if a.clear_steps:
        x.pop('steps', None)
    if status in ('done', 'dropped'):
        x.pop('steps', None)
        x.pop('stepAt', None)
    # Since when it has waited on the reviewer: from the change that made it wait. A wait whose start was not kept has none.
    if status != 'waiting':
        x.pop('waitingSince', None)
    elif a.action == 'add' or was['status'] != 'waiting':
        x['waitingSince'] = now_iso()
    # How far it has got, from real counts only: what is counted, how many there are, how many are done (and failed).
    if a.clear_progress:
        x.pop('progress', None)
    given = {k: getattr(a, 'progress_' + k) for k in ('done', 'total', 'of', 'failed')}
    if any(v is not None for v in given.values()):
        pr = dict(x.get('progress') or {})
        if not pr and (given['total'] is None or given['done'] is None):
            die('progress counts something real: give --progress-done with --progress-total and --progress-of ("films", '
                '"steps"). Nothing was changed.')
        if not pr and not (given['of'] or '').strip():
            die('progress says what it counts: add --progress-of ("films", "steps"). Nothing was changed.')
        pr.update({k: (v.strip() if isinstance(v, str) else v) for k, v in given.items() if v is not None})
        if pr.get('failed') == 0:
            pr.pop('failed')
        p = Problems()
        check_now({'progress': pr}, f'work "{a.id}"', p)
        if p.errors:
            die('; '.join(p.errors) + '. Nothing was changed.')
        x['progress'] = pr
    if a.clear_code:
        x.pop('code', None)
    if a.code:
        p = Problems()
        found = [e for e in (parse_code(c, f'work "{a.id}"', p) for c in a.code) if e]
        p.stop_if_any('BAD CODE LINK')
        x['code'] = (x.get('code') or []) + [e for e in found if e not in (x.get('code') or [])]
    if a.context is not None:
        x['context'] = max(0.0, min(100.0, a.context))
    if a.tokens is not None:
        x['tokens'] = a.tokens
    if a.minutes is not None:
        x['minutes'] = round(a.minutes, 1)
    if a.expect is not None:
        x['expect'] = round(a.expect, 1)
    g = dict(x.get('git') or {})
    for key, val in (('branch', a.branch), ('worktree', a.worktree), ('base', a.base)):
        if val:
            g[key] = val
    if a.pr:
        m = re.search(r'(\d+)/?$', a.pr)
        if not m:
            die('--pr takes a pull request number or its https:// address')
        g['pr'] = {'number': int(m.group(1)), 'state': 'OPEN', 'url': a.pr if a.pr.startswith('https://') else None}
    if g:
        if not root and g.get('worktree') and os.path.isabs(g['worktree']):
            g['worktree'] = os.path.basename(os.path.normpath(g['worktree']))    # no repository to be relative to
        x['git'] = git_state(root, g, not a.no_github, d) if root and (g.get('branch') or g.get('worktree')) else g
    if ck is not None and str(ck.get('rev', '')).upper() == 'HEAD':
        # The run is tied to the commit checked out in the work's folder, read in this same command, and only when that is
        # the branch's latest commit. With no commit, no folder to read, a folder at another commit, or uncommitted edits
        # in it (the run covered more than the commit), HEAD would be a guess: refused.
        gg = x.get('git') or {}
        if not gg.get('head'):
            die('--checks-rev HEAD needs a branch with a commit to tie the run to (--branch or --worktree, in a git '
                'repository); otherwise name the revision in words. Nothing was changed.')
        if gg.get('folder') != 'here':
            die('--checks-rev HEAD needs the folder the run happened in (--worktree, "." for the main checkout), to read the '
                'commit it was at; otherwise name the revision. Nothing was changed.')
        at = git(['rev-parse', '--verify', '--quiet', 'HEAD'], os.path.join(root, gg['worktree']))
        if at != gg['head']:
            die(f'--checks-rev HEAD: the folder is at {(at or "no commit")[:7]}, not the branch {gg.get("branch")}\'s latest commit '
                f'{gg["head"][:7]}. Name the commit the run was at instead. Nothing was changed.')
        if gg.get('dirty') is None:
            die('--checks-rev HEAD: git can\'t tell whether the folder has uncommitted changes (git status failed there), '
                'so the run may have covered more than its latest commit. Name the revision in words. Nothing was changed.')
        if gg.get('dirty'):
            die(f'--checks-rev HEAD: the folder has {gg["dirty"]} uncommitted change{"s" if gg["dirty"] != 1 else ""}, so the run covered more than '
                'its latest commit. Commit first, or name the revision in words. Nothing was changed.')
        ck['rev'] = gg['head']
        x['checks'] = ck
    x['updated'] = now_iso()
    went = stop_waiting(items, a.id) if status in OVER else ''
    save_work(d, data)
    gg = x.get('git') or {}
    print(f'{x["id"]}: {x["status"]}' + (f', {x["who"].get("kind")} {x["who"].get("name", "")}' if x.get('who') else '')
          + (f', branch {gg["branch"]}' if gg.get('branch') else '') + (', merged' if gg.get('merged') else '')
          + (f', {gg["ahead"]} commit(s) only on this computer' if gg.get('ahead') and not gg.get('pushed') else '')
          + (f', waits for {x["after"]}' if x.get('after') else '') + went)


def started_now(d, x, rid=None):
    """A piece that starts: since when, and in which round. The round under way is the one it is done in, unless --round
    says otherwise (rid); one already answered is over."""
    x['started'] = now_iso()
    rounds = [r for r in cost_load(d)['rounds'] if isinstance(r, dict)]
    if rid is None and 'round' not in x and rounds and rounds[-1].get('round') and not rounds[-1].get('answered'):
        x['round'] = rounds[-1]['round']


def stop_waiting(items, over):
    """Takes off every wait on a piece that is done, dropped or removed, and says whose."""
    freed = [x for x in items if x.get('after') == over]
    for x in freed:
        del x['after']
    return ''.join(f'. {x.get("id")} no longer waits' for x in freed)


def cmd_sync(a):
    """Write out/progress.json: the record the page shows live from its db (collection "progress", document "now")."""
    d = os.path.abspath(a.dir)
    p = Problems()
    cfg = load_config(d, p)
    raw = read_json(os.path.join(d, 'round.json'), 'round.json')
    raw = {'cards': raw} if isinstance(raw, list) else raw
    rnd = {'id': round_id(raw), 'title': str(raw.get('title') or raw.get('round') or round_id(raw))}     # half-written cards don't matter here
    costs, work = load_costs(d, p), load_work(d, p)
    asks = raw.get('cards', raw.get('items'))
    lint_stuck(work, p, asks if isinstance(asks, list) else ())
    p.stop_if_any('CANNOT SYNC')               # the work's warnings show here too, as in build
    read_saved(os.path.join(d, 'rounds', f'{rnd["id"]}-answered.json'))     # damaged: stop before anything is written
    started = cost_auto_start(d, rnd, costs)
    if started:
        print(started)
    cost_auto_transcripts(d, costs)
    cards = raw.get('cards', raw.get('items'))
    rnd['cards'] = cards
    ids = {str(c.get('id')) for c in cards if isinstance(c, dict) and c.get('id')} if isinstance(cards, list) else set()
    shows, waiting = shown_there(d, work)
    rec = progress_data(d, cfg, rnd, costs, work, ids, shows=shows)
    pane = pane_record(d, rnd, cards if isinstance(cards, list) else [], rec)
    check_leaks(d, rec, cfg, p, secret_values(a.secrets) if a.secrets else None)
    check_leaks(d, pane, cfg, p, secret_values(a.secrets) if a.secrets else None)
    refuse_not_finite(rec, 'the record', p)
    p.stop_if_any('CANNOT SYNC')
    _, _, counts, old, _, _ = answer_marks(d, rnd['id'], ids)
    write_round_index(d, costs)
    if old:
        print(f'warning: rounds/{rnd["id"]}-answered.json is from an earlier Supersteward, so nothing shows as sent or settled from it; '
              f'run supersteward.py answered {a.dir} --db <the answers> to update it')
    os.makedirs(os.path.join(d, 'out'), exist_ok=True)
    path = os.path.join(d, 'out', 'progress.json')
    write_json(path, rec)
    write_json(os.path.join(d, 'out', 'pane.json'), pane)       # what the optional read-only pane draws
    size = len(json.dumps(rec, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))      # as the db holds it
    n_sent, n_chat = counts['sent'], counts['chat']
    print(f'Wrote {show(path)} ({size // 1024 + 1} KB): {len(rec["work"])} pieces of work, {len(rec["rounds"])} rounds'
          + (f', {rec["totals"]["upNext"]} up next' if rec.get('upNext') else '')
          + (f', {n_sent} card{"s" if n_sent != 1 else ""} sent' if n_sent else '') + (f', {n_chat} accepted in chat' if n_chat else '')
          + (f', {len(rec["settled"])} settled' if rec.get('settled') else '') + '.')
    if waiting:
        print(f'Before and after on {", ".join(waiting)}: not in this record, as the artifact doesn\'t hold the files yet. They show once you build and publish.')
    print('Put it on the page: db_get "progress/now" for its version (none the first time), then db_write one op:')
    print('  {"op": "set", "path": "progress/now", "data": <the file\'s JSON>, "ifVersion": <that version, left out the first time>}')
    if size > DB_DOC_MAX * 0.8:
        print(f'warning: the record is {size / 1024:.0f} KiB, ' + ('over' if size > DB_DOC_MAX else 'near') + ' the 256 KiB the db '
              'takes in one document: keep fewer rounds or work items in costs.json and work.json, or shorter notes')


# ---------------------------------------------------------------- doctor

def cmd_doctor(a):
    """What this computer has, in plain words, and what to install for anything missing."""
    mac, linux = sys.platform == 'darwin', sys.platform.startswith('linux')
    install = {'ffmpeg': install_ffmpeg(),
               'node': 'brew install node' if mac else 'sudo apt install nodejs npm' if linux else 'winget install OpenJS.NodeJS',
               'git': 'xcode-select --install' if mac else 'sudo apt install git' if linux else 'winget install Git.Git',
               'gh': 'brew install gh, then gh auth login' if mac else 'see https://cli.github.com, then gh auth login'}
    rows = []

    def row(ok, what, fix=''):
        rows.append((ok, what, fix))
    row(sys.version_info >= (3, 9), f'Python {sys.version.split()[0]}', 'install Python 3.9 or newer')
    ff = shutil.which('ffmpeg') and shutil.which('ffprobe')
    if ff:
        enc = subprocess.run(['ffmpeg', '-hide_banner', '-encoders'], capture_output=True, text=True).stdout
        row(' libx264 ' in enc or ' h264_videotoolbox ' in enc, 'ffmpeg can make films that play on every phone', 'install a full ffmpeg: ' + install['ffmpeg'])
    else:
        row(False, 'ffmpeg, for films and stills', install['ffmpeg'])
    row(bool(shutil.which('git')), 'git, to see where work is and whether it is pushed', install['git'])
    gh = shutil.which('gh')
    gh_ok = gh and subprocess.run(['gh', 'auth', 'status'], capture_output=True, text=True).returncode == 0
    row(bool(gh_ok), 'GitHub CLI, to see pull requests (optional)', install['gh'] if not gh else 'gh auth login')
    node = shutil.which('node')
    row(bool(node), 'Node.js, for the page checker (optional)', install['node'])
    if node:
        pw = subprocess.run(['node', '-e', "require.resolve('playwright')"], capture_output=True, text=True, cwd=os.getcwd()).returncode == 0
        row(pw, 'Playwright, for the page checker (optional)', 'npm i -D playwright && npx playwright install chromium')
    for ok, what, fix in rows:
        print(('  ok      ' if ok else '  MISSING ') + what + ('' if ok else f'  →  {fix}'))
    needed = [r for r in rows[:3] if not r[0]]            # Python, ffmpeg and git; the rest are optional
    print('\nReady.' if not needed else '\nInstall what is marked MISSING above before building a page; the optional ones can wait.')
    sys.exit(0 if not needed else 1)


# ---------------------------------------------------------------- media

def ffmpeg_encoder():
    out = subprocess.run(['ffmpeg', '-hide_banner', '-encoders'], capture_output=True, text=True).stdout
    if ' libx264 ' in out:
        return ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high']
    if ' h264_videotoolbox ' in out:
        return ['-c:v', 'h264_videotoolbox', '-q:v', '65']
    die('this ffmpeg cannot write H.264 (no libx264); install a full ffmpeg build')


def fit_scale(max_side):
    return (f"scale=w='trunc(min(1,{max_side}/max(iw,ih))*iw/2)*2':h='trunc(min(1,{max_side}/max(iw,ih))*ih/2)*2'")


def has_alpha(path):
    try:
        return any(x in (probe(path)['pix_fmt'] or '') for x in ('rgba', 'argb', 'bgra', 'abgr', 'ya', 'yuva', 'gbrap', 'pal8'))
    except RuntimeError:
        return False


def size_text(path):
    n = os.path.getsize(path)
    return f'{n / 1e6:.1f} MB' if n >= 1e6 else f'{max(1, round(n / 1e3))} KB'


def make_film(src, out, a):
    enc = ffmpeg_encoder()
    vf = [fit_scale(a.max_side or 1600), 'setsar=1']
    if a.fps:
        vf.insert(0, f'fps={a.fps}')
    vf.append('format=yuv420p')
    cmd = ['ffmpeg', '-y', '-loglevel', 'error']
    if a.start is not None:
        cmd += ['-ss', str(a.start)]
    if a.end is not None:
        cmd += ['-to', str(a.end)]
    cmd += ['-i', src, '-map', '0:v:0']
    if a.keep_audio:
        cmd += ['-map', '0:a:0?', '-c:a', 'aac', '-b:a', '128k']
    else:
        cmd += ['-an']
    crf = ['-crf', str(a.crf)] if enc[1] == 'libx264' else []
    cmd += ['-vf', ','.join(vf)] + enc + crf + ['-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]
    run(cmd)
    return out


def make_still(src, out, a):
    vf = fit_scale(a.max_side or 2400)
    try:
        if out.endswith('.png'):
            run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-vf', vf, '-frames:v', '1', out])
        else:
            run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-vf', vf + ',format=yuvj444p', '-frames:v', '1', '-q:v', '2', out])
    except RuntimeError:
        if shutil.which('sips'):            # macOS reads HEIC and friends even where this ffmpeg can't
            with tempfile.TemporaryDirectory() as tmp:
                mid = os.path.join(tmp, 'still.png')
                subprocess.run(['sips', '-s', 'format', 'png', src, '--out', mid], capture_output=True, check=True)
                return make_still(mid, out, a)
        raise
    return out


def cmd_media(a):
    need_tools('ffmpeg', 'ffprobe')
    for src in a.inputs:
        if not os.path.isfile(src):
            die(f'{src} does not exist')
        ext = os.path.splitext(src)[1].lower()
        kind = a.as_kind or ('still' if ext in IMAGE_EXT - {'.gif'} or ext in {'.heic', '.heif', '.avif', '.tif', '.tiff', '.bmp'} else 'film')
        out_dir = a.out or os.path.dirname(os.path.abspath(src))
        os.makedirs(out_dir, exist_ok=True)
        stem = re.sub(r'[^A-Za-z0-9._-]+', '-', os.path.splitext(os.path.basename(src))[0]).strip('-.') or 'media'   # safe in a web address
        if kind == 'film':
            out = os.path.join(out_dir, stem + '.mp4')
            if os.path.abspath(out) == os.path.abspath(src):
                out = os.path.join(out_dir, stem + '-web.mp4')
            try:
                make_film(src, out, a)
                info = probe(out)
                poster = poster_for(out)
            except RuntimeError as e:
                die(f'{src}: {e}')
            print(f'{show(out)}  {info["w"]}×{info["h"]}, {info["duration"]:.1f} s, {size_text(out)} (poster {os.path.basename(poster)})')
        else:
            fmt = a.format if a.format != 'auto' else ('png' if has_alpha(src) else 'jpg')
            out = os.path.join(out_dir, stem + '.' + fmt)
            if os.path.abspath(out) == os.path.abspath(src):
                out = os.path.join(out_dir, stem + '-web.' + fmt)
            try:
                make_still(src, out, a)
                info = probe(out)
            except (RuntimeError, subprocess.CalledProcessError) as e:
                die(f'{src}: {e}')
            print(f'{show(out)}  {info["w"]}×{info["h"]}, {size_text(out)}')


def cmd_compare(a):
    need_tools('ffmpeg', 'ffprobe')
    enc = ffmpeg_encoder()
    try:
        ia, ib = probe(a.a), probe(a.b)
    except RuntimeError as e:
        die(str(e))
    height = min(ia['h'], ib['h'], a.height)
    height -= height % 2
    longest = max(ia['duration'], ib['duration'])

    def rate(info):
        try:
            n, dd = info['fps'].split('/')
            return float(n) / float(dd) if float(dd) else 30.0
        except (AttributeError, ValueError):
            return 30.0
    fps = min(120, max(round(rate(ia)), round(rate(ib)), 24))
    gap = a.gap - a.gap % 2
    color = '0x' + a.gap_color.lstrip('#')
    chain = (f'[0:v]fps={fps},scale=-2:{height},setsar=1,tpad=stop_mode=clone:stop_duration={longest:.3f},pad=iw+{gap}:ih:0:0:color={color}[l];'
             f'[1:v]fps={fps},scale=-2:{height},setsar=1,tpad=stop_mode=clone:stop_duration={longest:.3f}[r];'
             f'[l][r]hstack=inputs=2:shortest=1,trim=duration={longest:.3f},format=yuv420p')
    crf = ['-crf', str(a.crf)] if enc[1] == 'libx264' else []
    try:
        run(['ffmpeg', '-y', '-loglevel', 'error', '-i', a.a, '-i', a.b, '-filter_complex', chain, '-an'] + enc + crf
            + ['-pix_fmt', 'yuv420p', '-movflags', '+faststart', a.out])
        poster_for(a.out)
        info = probe(a.out)
    except RuntimeError as e:
        die(str(e))
    print(f'{show(a.out)}  {info["w"]}×{info["h"]}, {info["duration"]:.1f} s, {size_text(a.out)}')


# A contact sheet: each of a card’s films as a row of frames, on a mid grey that sets off both light and dark screens,
# and nothing else: no titles, labels or times, so a fresh look sees only what the films show. Frames are picked by the
# times they are shown at, read from the decoded film, not by their place in its index: a screen recording's rate
# varies, and a film trimmed without re-encoding keeps frames in its index that are never shown.
SHEET_GAP, SHEET_BG = 8, '0x8E8E93'
SHOWN = re.compile(r'\[showinfo@row([0-9]+) @ [^\]]*\] n: *[0-9]+ ')


def film_times(path):
    """The times, in seconds, of the frames a film shows, in the order they are decoded."""
    out = json.loads(run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                          'frame=best_effort_timestamp_time', '-of', 'json', path]))
    times = []
    for i, f in enumerate(out.get('frames') or []):
        try:
            times.append(float(f['best_effort_timestamp_time']))
        except (KeyError, TypeError, ValueError):
            raise RuntimeError(f'ffprobe gave no time for frame {i + 1}')
    return times


def sheet_picks(times, frames, start=None, end=None):
    """The frames on screen at `frames` moments spread evenly from the film's first frame to its last (or from start to
    end, in seconds from its first frame): their places in decoding order, one for each moment, so a frame held on
    screen across several moments is picked for each of them; and the moments' first second, last and spacing."""
    t = [x - times[0] for x in times]
    lo = min(max(start or 0.0, 0.0), t[-1])
    hi = min(end, t[-1]) if end is not None else t[-1]
    hi = max(hi, lo)
    step = (hi - lo) / (frames - 1)
    picks = [max(0, bisect.bisect_right(t, lo + k * step + 1e-6) - 1) for k in range(frames)]
    return picks, (lo, hi, step)


def sheet_rows(films, frames, width, start=None, end=None):
    """The filter that lays each film (its frame times) out as one row of frames, a tile for each moment, and what each
    row holds: (filter, [(tiles, first and last second, spacing, different frames)]). `select` passes a frame once, so
    each different frame is picked once, the row is split into a branch per tile that takes its frame, and `concat`
    puts the tiles in order; the showinfo after it counts the tiles that reach the row."""
    rows, said = [], []
    for i, times in enumerate(films):
        picks, (lo, hi, step) = sheet_picks(times, frames, start, end)
        once = sorted(set(picks))
        rows.append(f"[{i}:v]select='{'+'.join(f'eq(n,{k})' for k in once)}',scale={width}:-2,setsar=1,split={frames}"
                    + ''.join(f'[c{i}_{j}]' for j in range(frames)))
        rows += [f"[c{i}_{j}]select='eq(n,{once.index(k)})'[p{i}_{j}]" for j, k in enumerate(picks)]
        rows.append(''.join(f'[p{i}_{j}]' for j in range(frames))
                    + f'concat=n={frames}:v=1:a=0,showinfo@row{i},tile={frames}x1:padding={SHEET_GAP}:color={SHEET_BG}[t{i}]')
        said.append((frames, lo, hi, step, len(once)))
    for i in range(len(films)):
        below = SHEET_GAP if i < len(films) - 1 else 0
        rows.append(f'[t{i}]pad=iw:ih+{below}:0:0:color={SHEET_BG}[r{i}]')
    stack = ''.join(f'[r{i}]' for i in range(len(films)))
    stack += f'vstack=inputs={len(films)},' if len(films) > 1 else 'null,'
    rows.append(stack + f'pad=iw+{2 * SHEET_GAP}:ih+{2 * SHEET_GAP}:{SHEET_GAP}:{SHEET_GAP}:color={SHEET_BG}')
    return ';'.join(rows), said


def make_sheet(paths, graph, out):
    """Runs the sheet's filter; how many frames reached each row, in the films' order (its showinfo says each one)."""
    res = subprocess.run(['ffmpeg', '-y', '-hide_banner', '-nostats', '-loglevel', 'info'] + [x for p in paths for x in ('-i', p)]
                         + ['-filter_complex', graph, '-frames:v', '1', out], capture_output=True, text=True)
    if res.returncode:
        lines = [x for x in (res.stderr or '').strip().splitlines() if x.strip()]
        raise RuntimeError(lines[-1] if lines else 'ffmpeg failed')
    shown = {}
    for m in SHOWN.finditer(res.stderr or ''):
        shown[int(m.group(1))] = shown.get(int(m.group(1)), 0) + 1
    return [shown.get(i, 0) for i in range(len(paths))]


def cmd_sheets(a):
    """A contact sheet for each card with films: every film of the card a row of frames from its whole length, for a
    fresh look at the frames alone before the card says Verified (references/cards.md)."""
    need_tools('ffmpeg', 'ffprobe')
    d = os.path.abspath(a.dir)
    if not os.path.isdir(d):
        die(f'{d} is not a folder; start one with: supersteward.py init {d}')
    if not 2 <= a.frames <= 40:
        die('--frames must be between 2 and 40')
    if not 40 <= a.width <= 800:
        die('--width must be between 40 and 800 pixels')
    if (a.start is not None and a.start < 0) or (a.end is not None and a.end <= (a.start or 0)):
        die('--from must be 0 or more, and --to after it')
    r = read_json(os.path.join(d, 'round.json'), 'round.json')
    cards = r if isinstance(r, list) else (r.get('cards', r.get('items')) if isinstance(r, dict) else None)
    if not isinstance(cards, list):
        die('round.json needs "cards": a list of cards (see references/cards.md)')
    wanted, films, problems = list(dict.fromkeys(a.card or [])), {}, []
    known = {str(c.get('id') or '') for c in cards if isinstance(c, dict)}
    for cid in wanted:
        if cid not in known:
            problems.append(f'round.json has no card "{cid}"')
    for c in cards:
        if not isinstance(c, dict) or (wanted and str(c.get('id') or '') not in wanted):
            continue
        cid = str(c.get('id') or '')
        srcs = [o.get('media') for o in c.get('options') or [] if isinstance(o, dict)
                and os.path.splitext(str(o.get('media') or ''))[1].lower() in VIDEO_EXT]
        if not srcs:
            if wanted:
                problems.append(f'card "{cid}" has no film: a sheet is made of a card’s films')
            continue
        if not ID.match(cid):
            problems.append(f'card "{cid}" needs an "id" of letters, digits, - and _ (at most 64)')
            continue
        for src in srcs:
            path = inside(d, src)
            if not path or not os.path.isfile(path):
                problems.append(f'card "{cid}": {src} does not exist' if path else f'card "{cid}": "{src}" must be a relative path inside the Supersteward folder')
        films[cid] = srcs
    if problems:
        die('no sheets made:\n  - ' + '\n  - '.join(problems))
    out_dir = os.path.join(d, 'out', 'sheets')
    if not wanted and os.path.isdir(out_dir):    # the sheets of the round as it is now, none of a card it no longer has
        for name in os.listdir(out_dir):
            if name.endswith('.png') and name[:-4] not in films:
                os.remove(os.path.join(out_dir, name))
    if not films:
        print('No card in this round has a film, so there is no sheet to make.')
        return
    os.makedirs(out_dir, exist_ok=True)
    for cid, srcs in films.items():
        out = os.path.join(out_dir, cid + '.png')
        paths = [inside(d, src) for src in srcs]
        try:
            times = [film_times(p) for p in paths]
            empty = [src for src, t in zip(srcs, times) if not t]
            if empty:
                die(f'card "{cid}": ffprobe found no frames in {", ".join(empty)}')
            graph, said = sheet_rows(times, a.frames, a.width, a.start, a.end)
            got = make_sheet(paths, graph, out)
        except RuntimeError as e:
            if os.path.isfile(out):       # an older sheet would look like this one
                os.remove(out)
            die(f'card "{cid}": {e}')
        short = [f'{src}: {g} of {k} frames' for src, g, (k, *_) in zip(srcs, got, said) if g != k]
        if short:                   # a row with empty tiles is never handed over as if it were whole
            os.remove(out)
            die(f'card "{cid}": no sheet made, ffmpeg gave fewer frames than were picked:\n  - ' + '\n  - '.join(short))
        print(f'{show(out)}  {len(srcs)} film{"s" if len(srcs) != 1 else ""}, a row each, top to bottom:')
        for src, (k, first, last, step, different) in zip(srcs, said):
            held = f'; {different} different, a frame repeats while the film holds it on screen' if different < k else ''
            print(f'  {src}: {k} frames, {first:.2f} s to {last:.2f} s, every {step:.2f} s{held}')
    print('\nHand a sheet, and nothing else, to a fresh look before its film says Verified (references/cards.md).')


# ---------------------------------------------------------------- init and example

def copy_files(src_dir, dest, names):
    os.makedirs(dest, exist_ok=True)
    for name in names:
        target = os.path.join(dest, name)
        if os.path.exists(target):
            print(f'kept {show(target)} (already there)')
            continue
        shutil.copyfile(os.path.join(src_dir, name), target)
        print(f'wrote {show(target)}')


def write_gitignore(dest):
    path = os.path.join(dest, '.gitignore')
    if not os.path.exists(path):
        with open(path, 'w', encoding='utf-8') as f:
            f.write('# Built pages and the publish plan are made again by supersteward.py build\nout/\n# Films and stills can be large; keep them out of git unless you want them\nmedia/\n')


def cmd_init(a):
    copy_files(STARTER, a.dir, ['config.json', 'round.json', 'costs.json', 'work.json'])
    os.makedirs(os.path.join(a.dir, 'media'), exist_ok=True)
    write_gitignore(a.dir)
    print(f'\nNext: set the title in {os.path.join(a.dir, "config.json")}, write the first cards in round.json, '
          f'then: supersteward.py build {a.dir}')


def gen(args):
    run(['ffmpeg', '-y', '-loglevel', 'error'] + args)


# The example's mock-up screens, drawn with FFmpeg shapes: a phone-sized list of cards (390 x 844 points).
EX_W, EX_H = 390, 844
EX_PAPER, EX_LINE, EX_SOFT, EX_INK, EX_BLUE = '0xF2F2F5', '0xDCDCE2', '0xC9C9D0', '0x1D1D1F', '0x2F6FEB'


def example_screen(header=None, gap=20, pad=20, x0=0, top=None):
    """One mock-up screen: a header, then cards of one size down the page, gap points apart. The first card sits 40
    points under the header whatever the gap (or at top), so two screens differ only in the space between cards."""
    W, H, line, soft, ink, blue = EX_W, EX_H, EX_LINE, EX_SOFT, EX_INK, EX_BLUE
    boxes = [f'drawbox=x={x0}:y=0:w={W}:h=100:color={header or "0xFFFFFF"}:t=fill',
             f'drawbox=x={x0}:y=100:w={W}:h=1:color={line}:t=fill',
             f'drawbox=x={x0 + 20}:y=58:w=150:h=16:color={"0xFFFFFF" if header else ink}:t=fill',
             f'drawbox=x={x0 + 310}:y=52:w=60:h=28:color={"0xFFFFFF@0.85" if header else blue}:t=fill']
    y, hgt = (top if top is not None else 140), 140
    while y + 120 < H:
        boxes += [f'drawbox=x={x0 + pad}:y={y}:w={W - 2 * pad}:h={hgt}:color=0xFFFFFF:t=fill',
                  f'drawbox=x={x0 + pad + 16}:y={y + 18}:w=40:h=40:color={soft}:t=fill',
                  f'drawbox=x={x0 + pad + 70}:y={y + 22}:w=150:h=13:color={ink}@0.85:t=fill',
                  f'drawbox=x={x0 + pad + 70}:y={y + 44}:w=100:h=10:color={soft}:t=fill',
                  f'drawbox=x={x0 + pad + 16}:y={y + 76}:w={W - 2 * pad - 32}:h=10:color={line}:t=fill',
                  f'drawbox=x={x0 + pad + 16}:y={y + 96}:w={W - 2 * pad - 80}:h=10:color={line}:t=fill']
        y += hgt + gap
    return ','.join(boxes)


def example_spacing(x0_right, tight=10):
    """The spacing still's two halves: the same cards, the same padding and the same height. Only the gap between the
    cards differs (24 points on the left, 10 on the right), so the picture asks about spacing and nothing else."""
    return example_screen(gap=24), example_screen(gap=tight, x0=x0_right)


def example_dates(d, now):
    """The sample's own times, moved together so its latest is 20 minutes ago: left as written, a sample made weeks later
    would say it was just updated beside a task that has waited for nineteen days."""
    when, names = re.compile(r'"(\d{4}-\d\d-\d\dT\d\d:\d\d\+00:00)"'), ['costs.json', 'work.json', 'rounds/r2-answered.json', 'rounds/r3-answered.json']
    texts = {}
    for name in names:
        with open(os.path.join(d, name), encoding='utf-8') as f:
            texts[name] = f.read()
    # The week's reset is ahead of the rest, and set apart (cmd_example).
    last = max(dt.datetime.fromisoformat(t) for t in when.findall(texts['work.json']))
    by = now.replace(second=0, microsecond=0) - dt.timedelta(minutes=20) - last
    for name, text in texts.items():
        with open(os.path.join(d, name), 'w', encoding='utf-8') as f:
            f.write(when.sub(lambda m: '"' + (dt.datetime.fromisoformat(m.group(1)) + by).strftime('%Y-%m-%dT%H:%M+00:00') + '"', text))


def cmd_example(a):
    need_tools('ffmpeg', 'ffprobe')
    enc = ffmpeg_encoder()
    copy_files(EXAMPLE, a.dir, ['config.json', 'round.json', 'costs.json', 'work.json'])
    shutil.copytree(os.path.join(EXAMPLE, 'rounds'), os.path.join(a.dir, 'rounds'), dirs_exist_ok=True)   # two answered rounds, for the record's counts
    write_gitignore(a.dir)
    # This week's reading is of now, so the page shows whether the week lasts: one from a week gone by says nothing.
    path, now = os.path.join(a.dir, 'costs.json'), dt.datetime.now(dt.timezone.utc)
    example_dates(a.dir, now)
    costs = read_json(path, 'costs.json')
    costs['weekly'].update(at=iso(now), resetsAt=iso(now.replace(minute=0) + dt.timedelta(days=2, hours=13)))
    write_json(path, costs)
    media = os.path.join(a.dir, 'media')
    os.makedirs(media, exist_ok=True)
    W, H, D = EX_W, EX_H, 2.4
    paper, line, soft, ink, blue = EX_PAPER, EX_LINE, EX_SOFT, EX_INK, EX_BLUE
    screen = example_screen

    card = (f'color=c=0xFFFFFF:s=350x220:d={D}:r=60,format=rgba,'
            f'drawbox=x=0:y=0:w=350:h=220:color={blue}@0.10:t=fill,'
            f'drawbox=x=20:y=22:w=44:h=44:color={blue}:t=fill,drawbox=x=78:y=26:w=150:h=14:color={ink}:t=fill,'
            f'drawbox=x=78:y=50:w=110:h=10:color={soft}:t=fill,drawbox=x=20:y=90:w=310:h=10:color={line}:t=fill,'
            f'drawbox=x=20:y=110:w=280:h=10:color={line}:t=fill,drawbox=x=20:y=130:w=230:h=10:color={line}:t=fill,'
            f'drawbox=x=20:y=166:w=96:h=34:color={blue}:t=fill')
    bg = f'color=c={paper}:s={W}x{H}:d={D}:r=60,format=rgba,{screen(top=360)}'     # the top slot waits for the new card
    ease = "pow(1-clip((t-0.35)/0.5,0,1),3)"
    films = {
        'enter-slide': f"{bg}[bg];{card}[c];[bg][c]overlay=x=20:y='120+(844-120)*{ease}':eval=frame,format=yuv420p",
        'enter-fade': f"{bg}[bg];{card},fade=t=in:st=0.35:d=0.4:alpha=1[c];[bg][c]overlay=x=20:y='120+28*{ease}':eval=frame,format=yuv420p",
        'enter-pop': (f"{bg}[bg];{card},fade=t=in:st=0.35:d=0.18:alpha=1,"
                      f"scale=w='2*trunc(175*(0.86+0.14*(1-pow(1-clip((t-0.35)/0.32,0,1),3))))':h=-2:eval=frame[c];"
                      f"[bg][c]overlay=x='20+(350-overlay_w)/2':y='120+(220-overlay_h)/2':eval=frame,format=yuv420p"),
    }
    crf = ['-crf', '20'] if enc[1] == 'libx264' else []
    for name, graph in films.items():
        out = os.path.join(media, name + '.mp4')
        try:
            gen(['-filter_complex', graph, '-t', str(D)] + enc + crf + ['-pix_fmt', 'yuv420p', '-movflags', '+faststart', out])
        except RuntimeError as e:
            die(f'could not make {name}.mp4: {e}')
        print(f'wrote {show(out)}')
    stills = {
        'header-blue': f'color=c={paper}:s={W}x{H},{screen(header="0x2F6FEB")}',
        'header-green': f'color=c={paper}:s={W}x{H},{screen(header="0x1F9D55")}',
        'header-violet': f'color=c={paper}:s={W}x{H},{screen(header="0x7C5CFF")}',
        'spacing': f'color=c=0xE4E4E9:s={2 * W + 40}x{H},' + ','.join(example_spacing(W + 40)),
        'spacing-r3': f'color=c=0xE4E4E9:s={2 * W + 40}x{H},' + ','.join(example_spacing(W + 40, 2)),     # as it was sent back in round 3
    }
    for name, graph in stills.items():
        out = os.path.join(media, name + '.png')
        try:
            gen(['-f', 'lavfi', '-i', graph, '-frames:v', '1', out])
        except RuntimeError as e:
            die(f'could not make {name}.png: {e}')
        print(f'wrote {show(out)}')
    # Round 3's answers on pictures hold the very files they were given on, so a card asked again can show what was sent back.
    path = os.path.join(a.dir, 'rounds', 'r3-answered.json')
    with open(path, encoding='utf-8') as f:
        saved = json.load(f)
    for o in (o for c in saved['cards'] for o in c.get('options') or []):
        if o.get('src'):
            o['hash'] = sha1(os.path.join(a.dir, o['src']))[:12]
    write_json(path, saved)
    print(f'\nExample ready. Its films and pictures are mock-ups drawn here, not captures of an app. Build it with: supersteward.py build {a.dir}')


# ---------------------------------------------------------------- command line

def main(argv=None):
    ap = argparse.ArgumentParser(prog='supersteward.py', description='Supersteward: decisions, progress and cost between you and your agents (see SKILL.md).')
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('doctor', help='what this computer has, and what to install')
    s.set_defaults(fn=cmd_doctor)
    s = sub.add_parser('init', help='start a Supersteward folder')
    s.add_argument('dir')
    s.set_defaults(fn=cmd_init)
    s = sub.add_parser('example', help='a complete example round with placeholder media')
    s.add_argument('dir')
    s.set_defaults(fn=cmd_example)
    s = sub.add_parser('media', help='make films and stills page-ready')
    s.add_argument('inputs', nargs='+')
    s.add_argument('--out', help='folder for the results (default: next to each input)')
    s.add_argument('--as', dest='as_kind', choices=('film', 'still'), help='treat every input as a film or a still')
    s.add_argument('--max-side', type=int, help='longest side in pixels (default: 1600 for films, 2400 for stills)')
    s.add_argument('--crf', type=int, default=23, help='film quality, lower is better (default 23)')
    s.add_argument('--fps', type=int, help='frame rate for films (default: as recorded)')
    s.add_argument('--from', dest='start', type=float, help='start the film at this second')
    s.add_argument('--to', dest='end', type=float, help='end the film at this second')
    s.add_argument('--keep-audio', action='store_true', help='keep the sound (the page plays films muted)')
    s.add_argument('--format', choices=('auto', 'jpg', 'png'), default='auto', help='stills: JPEG, or PNG where there is transparency (auto)')
    s.set_defaults(fn=cmd_media)
    s = sub.add_parser('compare', help='two films side by side at the same height')
    s.add_argument('a')
    s.add_argument('b')
    s.add_argument('--out', required=True)
    s.add_argument('--height', type=int, default=1280)
    s.add_argument('--gap', type=int, default=16)
    s.add_argument('--gap-color', default='#F5F5F7')
    s.add_argument('--crf', type=int, default=21)
    s.set_defaults(fn=cmd_compare)
    s = sub.add_parser('sheets', help='a contact sheet of every film card, for a fresh look at its frames alone')
    s.add_argument('dir')
    s.add_argument('--card', action='append', help='only this card (again for more)')
    s.add_argument('--frames', type=int, default=10, help='frames in a film\'s row, its first to its last (default 10)')
    s.add_argument('--width', type=int, default=240, help='width of each frame in pixels (default 240)')
    s.add_argument('--from', dest='start', type=float, help='first second to take frames from (default: the film\'s start)')
    s.add_argument('--to', dest='end', type=float, help='last second to take frames from (default: the film\'s end)')
    s.set_defaults(fn=cmd_sheets)
    s = sub.add_parser('build', help='check the round and build the page')
    s.add_argument('dir')
    s.add_argument('--secrets', help='a NAME=value file (.env): stop if any of its values would be on the page; they are never printed or kept')
    s.add_argument('--fresh-into', help=argparse.SUPPRESS)       # the second build's own folder (fresh_build)
    s.add_argument('--fresh-at', help=argparse.SUPPRESS)         # and the first build's clock
    s.set_defaults(fn=lambda a: build(a.dir, secrets=a.secrets, into=a.fresh_into,
                                      at=dt.datetime.fromisoformat(a.fresh_at) if a.fresh_at else None))
    s = sub.add_parser('published', help='after a successful publish: remember what the artifact holds')
    s.add_argument('dir')
    s.add_argument('--slug')
    s.add_argument('--url')
    s.add_argument('--no-cost', action='store_true', help='leave costs.json alone')
    s.set_defaults(fn=cmd_published)
    s = sub.add_parser('stale', help='files on the artifact the page no longer uses')
    s.add_argument('dir')
    s.add_argument('listing', help='a file holding the list_files result')
    s.set_defaults(fn=cmd_stale)
    s = sub.add_parser('answered', help='save the answered round from the db answers')
    s.add_argument('dir')
    s.add_argument('--db', required=True, help='a file holding the db_query result for collection "answers"')
    s.add_argument('--thread', help='the comment thread of the send you replied to (with --status); with --send, both must match')
    s.add_argument('--send', help='the id of the send (or record from the chat) you replied to, as the digest shows it (with --status)')
    s.add_argument('--use-drafts', action='store_true',
                   help='only when the reviewer tells you in chat to use their saved answers: keep the drafts as a record from the '
                        'chat (Accepted in chat on the page, never Sent)')
    s.add_argument('--summary', help='a JSON file {"<card id>": "what they decided"}')
    s.add_argument('--status', choices=('open', 'replied', 'resolved'),
                   help='replied or resolved: you replied to (or resolved) the send named by --send or --thread, so the answers it '
                        'holds show as Claude replied on the page after the next sync (never Decide later); open: take that mark back')
    s.add_argument('--replies', help='with --status replied: a JSON file {"<card id>": "what you replied"}, shown on each card')
    s.add_argument('--note', default='', help='anything still open, in a few words')
    s.add_argument('--no-cost', action='store_true', help='leave costs.json alone')
    s.set_defaults(fn=cmd_answered)
    s = sub.add_parser('ran', help='record whether what an answer set going ran (the page shows it beside the answer)')
    s.add_argument('dir')
    s.add_argument('--card', required=True, help='the card whose action you ran')
    g = s.add_mutually_exclusive_group()
    g.add_argument('--failed', metavar='WHY', help='it did not run: why, in one plain line')
    g.add_argument('--open', action='store_true', help='take the mark back: not run yet')
    s.add_argument('--changed', metavar='WHAT', help='with --failed: what it had already changed when it stopped, in one plain line')
    s.set_defaults(fn=cmd_ran)
    s = sub.add_parser('lessons', help='record why a round went as it did, apart from the reviewer’s words')
    s.add_argument('dir')
    s.add_argument('--round', help='round id (default: the one in round.json)')
    s.add_argument('--why', help='why the chosen option was chosen')
    s.add_argument('--dead-end', action='append', dest='dead_end', help='an approach that did not work; repeat for more')
    s.add_argument('--next', help='what to do differently next time')
    s.add_argument('--text', help='further lesson notes')
    s.add_argument('--file', help='read lesson notes from a text or JSON file')
    s.add_argument('--show', action='store_true', help='show the lessons recorded for the round')
    s.set_defaults(fn=cmd_lessons)
    s = sub.add_parser('cost', help='log a round’s time and cost')
    s.add_argument('dir')
    s.add_argument('action', choices=('start', 'agent', 'transcript', 'published', 'answered', 'usage', 'break', 'note', 'auto-mode', 'show'))
    s.add_argument('--round', help='round id (default: the round in round.json, or the last one logged)')
    s.add_argument('--title', help='round title, at start')
    s.add_argument('--usage', type=figure_arg(float, share), help='weekly limit used, in percent (from get_usage or /usage)')
    s.add_argument('--resets', help='with usage: when the weekly limit resets (ISO time)')
    s.add_argument('--name', help='agent name')
    s.add_argument('--id', help='the agent\'s own id: logging it again updates its entry instead of adding one')
    s.add_argument('--tokens', type=figure_arg(int), help='agent tokens, from its task notification (its last request, not the whole run); leave out what you can\'t read')
    s.add_argument('--source', choices=SOURCES, help='where the tokens were read (default: notification)')
    s.add_argument('--file', action='append', help='with transcript: a Claude Code transcript (.jsonl) or a folder of them; repeat for more')
    s.add_argument('--minutes', type=figure_arg(float), help='agent minutes, from its task notification')
    s.add_argument('--model', help='agent model, e.g. "Opus 5.5"')
    s.add_argument('--work', help='with agent: the id of the piece of work it did, so its whole cost counts there')
    s.add_argument('--effort', help='agent effort: low, medium, high, xhigh, max or ultra')
    s.add_argument('--usd', type=money_arg, help='money spent on the round, where you know it (an exact decimal amount)')
    s.add_argument('--text', help='a note on the round; with break, why the usual starts again')
    s.add_argument('--server', choices=AUTO_MODE, help='with auto-mode: the Auto mode server row of /status (off: the session isn\'t in auto mode)')
    s.add_argument('--at', help='an ISO time instead of now')
    s.set_defaults(fn=cmd_cost)
    s = sub.add_parser('work', help='log who is working on what, where, and its git state')
    s.add_argument('dir')
    s.add_argument('action', choices=('add', 'update', 'refresh', 'remove', 'show'))
    s.add_argument('--id', help='the work’s id: letters, digits, - and _')
    s.add_argument('--title', help='what it is, in plain words')
    s.add_argument('--status', choices=WORK_STATUS, help='working (In progress), waiting (Needs you), review (Being checked), stuck, done, dropped (with --reason) or queued (Up next: agreed to, not started)')
    s.add_argument('--waits-for', help='with queued: the id of the piece of work it waits for; goes by itself when that one is done; empty takes it off')
    s.add_argument('--order', type=int, help='with queued: its place in Up next, 1 for first (as added otherwise)')
    s.add_argument('--reason', help='with --status dropped: why, in a few words')
    s.add_argument('--kind', choices=WHO_KINDS, help='who: the main session, a separate Claude session, a helper subagent, or a person')
    s.add_argument('--name', help='the session’s or agent’s name')
    s.add_argument('--agent', help='the agent type, e.g. general-purpose or reviewer')
    s.add_argument('--model', help='model, e.g. claude-opus-5-5 or "Opus 5.5"')
    s.add_argument('--effort', choices=EFFORTS, help='reasoning effort')
    s.add_argument('--context', type=figure_arg(float, share), help='how full its context window is, in percent (get_usage)')
    s.add_argument('--tokens', type=figure_arg(int), help='tokens so far (from its task notification)')
    s.add_argument('--minutes', type=figure_arg(float), help='minutes so far')
    s.add_argument('--expect', type=figure_arg(float, planned), help='how many minutes it should take: give it when the work starts (refused once it is finished)')
    s.add_argument('--branch', help='its git branch')
    s.add_argument('--worktree', help='its folder (a git worktree): relative to the repository, or absolute; stored relative')
    s.add_argument('--base', help='the branch it merges into (default: the repository’s default branch)')
    s.add_argument('--pr', help='a pull request number or https:// address, when the GitHub CLI is not there to find it')
    s.add_argument('--round', help='the round it belongs to')
    s.add_argument('--note', help='one line on where it stands')
    s.add_argument('--summary', help='what it delivered, in plain words (the compilation of the work)')
    s.add_argument('--next', help='its next step, in one line')
    s.add_argument('--before', help='a film or still of how it was, in media/; goes with --after; an empty value takes it off')
    s.add_argument('--after', help='a film or still of how it is now, in media/; an empty value takes both off')
    s.add_argument('--before-alt', help='what --before shows, in one plain line, for someone who cannot see it')
    s.add_argument('--after-alt', help='what --after shows, in one plain line, for someone who cannot see it')
    s.add_argument('--checks-run', type=int, help='checks or tests run, from a real run')
    s.add_argument('--checks-passed', type=int, help='of those, how many passed')
    s.add_argument('--checks-why', help='with a failed check: one plain line saying what failed (e.g. "search loses its place when you go back"), at most 140 characters')
    s.add_argument('--checks-what', help='what ran, in plain words (e.g. "Unit tests for the merge")')
    s.add_argument('--checks-where', help='where it ran (e.g. "iPhone 17 Simulator", "Chromium at phone width")')
    s.add_argument('--checks-rev', help='the revision the run covered: a commit, or HEAD for the commit in the work'"'"'s folder (--worktree), refused unless it is the branch'"'"'s latest and the folder is clean')
    s.add_argument('--checks-at', help='when it ran, as an ISO time (default: now, with a new --checks-run)')
    s.add_argument('--checks-skipped', help='what the run didn’t cover, as a list (e.g. "a real phone, Dark mode"); the page says the first three')
    s.add_argument('--checks-url', help='an https:// link to the run’s evidence')
    s.add_argument('--evidence', choices=EVIDENCE_STATES, help='what the work rests on: verified (you ran, measured or filmed it), inferred (reasoned, not run) or unverified')
    s.add_argument('--evidence-how', help='how, in a few words (verified needs it, in the same command)')
    s.add_argument('--found', type=int, help='review findings found')
    s.add_argument('--fixed', type=int, help='review findings fixed')
    s.add_argument('--reopened', type=int, help='times it came back after the reviewer approved it')
    s.add_argument('--phase', choices=WORK_PHASES + ('',), help='what it is doing now, while working or being checked: '
                   'reading, planning, editing, building, checking (Running checks) or reviewing; an empty value takes it off')
    s.add_argument('--step', help='the step it is on now: a file, a command (in `backticks`) or a few words; empty takes it off. '
                   f'A step that ends is kept in its history, the last {STEPS_MAX}')
    s.add_argument('--ended', choices=('ok', 'failed'), help='how the step that ends with this command went (with the next --step or --phase, or --status waiting or stuck)')
    s.add_argument('--ended-ran', help='with --ended: what that step ran, e.g. "npm test", on one line')
    s.add_argument('--ended-out', help=f'with --ended: the lines that matter of what came back (why it failed), at most {OUT_LINES} lines and {OUT_MAX} characters')
    s.add_argument('--clear-steps', action='store_true', help='take the history of ended steps off')
    s.add_argument('--progress-done', type=int, help='how many are done, from a real count (with --progress-total and --progress-of)')
    s.add_argument('--progress-total', type=int, help='how many there are in all')
    s.add_argument('--progress-of', help='what is counted, in a few words: "films", "steps"')
    s.add_argument('--progress-failed', type=int, help='how many of them failed')
    s.add_argument('--clear-progress', action='store_true', help='take the progress off')
    s.add_argument('--parent', help='the id of the piece of work that started this one (a helper sits under it); empty takes it off')
    s.add_argument('--code', action='append', help='a place in the code, path:line (relative to the repository); repeat for more')
    s.add_argument('--clear-code', action='store_true', help='drop its code links before adding --code ones')
    s.add_argument('--no-github', action='store_true', help='don’t ask GitHub about pull requests')
    s.set_defaults(fn=cmd_work)
    s = sub.add_parser('sync', help='write out/progress.json, the live record the page reads from its db')
    s.add_argument('dir')
    s.add_argument('--secrets', help='a NAME=value file (.env): stop if any of its values would be on the page; they are never printed or kept')
    s.set_defaults(fn=cmd_sync)
    # An option is taken only by its whole name: argparse would read --fi as --file, so a step allowed by its prefix
    # (an eval's permission rule, say) could be given a file under a name nothing checks for.
    ap.allow_abbrev = False
    for x in ap._actions:
        for sp in (getattr(x, 'choices', None) or {}).values() if isinstance(getattr(x, 'choices', None), dict) else ():
            sp.allow_abbrev = False
    a = ap.parse_args(argv)
    a.fn(a)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(2)                    # a crash is not a failed check
