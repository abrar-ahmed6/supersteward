#!/usr/bin/env python3
"""supersteward.py: Supersteward's command line. SKILL.md, one folder up, explains the loop.

  supersteward.py doctor                        what this computer has, and what to install
  supersteward.py init DIR                      start a Supersteward folder: config, round, costs, work
  supersteward.py example DIR                   a complete example, with placeholder films and stills made here
  supersteward.py media IN... [--out DIR]       make films and stills page-ready (H.264 MP4 with a poster, or JPEG/PNG)
  supersteward.py compare A B --out FILE        two films side by side at the same height (before | after)
  supersteward.py build DIR                     check the round and its media, write DIR/out/index.html and out/publish.json
  supersteward.py published DIR [--slug S --url U]   after a publish succeeded: remember what the artifact now holds
  supersteward.py stale DIR LISTING             files on the artifact the page no longer uses (LISTING: list_files output)
  supersteward.py answered DIR --db FILE [--thread ID] [--summary FILE] [--status open|replied|resolved] [--note TEXT]
  supersteward.py cost DIR start|agent|published|answered|usage|note|show ...
  supersteward.py work DIR add|update|refresh|show ...   who is working on what, where, and its git state
  supersteward.py sync DIR                      the live Progress record for the page's db (out/progress.json)

Needs Python 3.9+, ffmpeg and ffprobe for media, and git for work. Nothing else.
"""
import argparse
import datetime as dt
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
import unicodedata
from urllib.parse import quote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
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
ID = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
SAFE_PATH = re.compile(r'^[A-Za-z0-9._/-]+$')   # media paths go into URLs as they are
WORK_STATUS = ('working', 'waiting', 'review', 'stuck', 'done')
WHO_KINDS = ('main', 'session', 'subagent', 'person')
EFFORTS = ('low', 'medium', 'high', 'xhigh', 'max')
MODES = ('one', 'many', 'none')
KINDS = ('motion', 'look', 'text')
REVERSIBLE = ('easy', 'hard')
TEXT_MAX = 2000                    # characters in one text option: a wording to compare, not a document
EVIDENCE_MAX = 80                  # characters in a card's evidence line
# A score or a percentage in an evidence line, in any spelling: %, ％ (read as %), percent, per cent, percentile, 8/10 or
# ４/５, "out of", a score, or confidence given as a number. A count of what was done ("9 of 10 runs passed") is fine.
EVIDENCE_SCORE = re.compile(r'%|\bper[\s-]*cent|\d\s*/\s*(?:5|10|100)\b|\bout of \d|\bscore|\bconfiden(?:ce|t)\b\W*(?:(?:of|is|at|level|score)\W+)?\.?\d', re.I)

# The page's icons: one family of outlines, drawn in currentColor at 1.5 px on 16 px with round ends (claude.ai's own
# icons measure 1.25 px at 20 px and 1.2 to 1.6 px at 16 px), always beside a word. Most are Lucide's (ISC; check, x,
# chevrons, arrows, clock, code, lock, play and terminal come to Lucide from Feather, MIT): the README carries both
# notices. They sit once in the page as symbols (i-<name>, 24 units) and are drawn with <use>.
ICONS = {
    'inbox': '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11"/>',
    'layers': '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
    'gauge': '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    'bot': '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
    'terminal': '<path d="M12 19h8"/><path d="m4 17 6-6-6-6"/>',
    'window': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M14 4v4M18 4v4M2 8h20"/>',
    'user': '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    'cpu': '<path d="M12 20v2M12 2v2M17 20v2M17 2v2M2 12h2M2 17h2M2 7h2M20 12h2M20 17h2M20 7h2M7 20v2M7 2v2"/><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    'laptop': '<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>',
    'cloud': '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9"/>',
    'pr': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>',
    'pr-closed': '<path d="m15.5 3.5 5 5M15.5 8.5l5-5M18 11.62V15M6 9v12"/><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/>',
    'merge': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
    'branch': '<path d="M15 6a9 9 0 0 0-9 9V3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>',
    'commit': '<circle cx="12" cy="12" r="3"/><path d="M3 12h6M15 12h6"/>',
    'dashed': '<circle cx="12" cy="12" r="10" stroke-dasharray="3.93 3.92"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'x': '<path d="M18 6 6 18M6 6l12 12"/>',
    'scan': '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    'coins': '<path d="M13.744 17.736a6 6 0 1 1-7.48-7.48"/><path d="M15 6h1v4"/><path d="m6.134 14.768.866-.5 2 3.464"/><circle cx="16" cy="8" r="6"/>',
    'memory': '<path d="M12 12v-2M12 18v-2M16 12v-2M16 18v-2M2 11h1.5M20 18v-2M20.5 11H22M4 18v-2M8 12v-2M8 18v-2"/><rect x="2" y="6" width="20" height="10" rx="2"/>',
    'file': '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/>',
    'code': '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    'note': '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M7 8h10M7 12h6"/>',
    'mic': '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
    'wand': '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/>',
    # Claude's mark on the page: a plain four-point sparkle (Supersteward's own drawing), filled in clay. Never Claude's logo.
    'sparkle': '<path d="M12 2.5c.7 5.2 4.3 8.8 9.5 9.5-5.2.7-8.8 4.3-9.5 9.5-.7-5.2-4.3-8.8-9.5-9.5 5.2-.7 8.8-4.3 9.5-9.5z" fill="currentColor" stroke="none"/>',
    'send': '<path d="m5 12 7-7 7 7M12 19V5"/>',
    'out': '<path d="M7 7h10v10M7 17 17 7"/>',
    'chev': '<path d="m9 18 6-6-6-6"/>',
    'down': '<path d="m6 9 6 6 6-6"/>',
    'prev': '<path d="m15 18-6-6 6-6"/>',
    'undo': '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
    'lock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'flask': '<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094M8.5 2h7"/>',
    'trend': '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
    'calendar': '<path d="M16 2v3M17 15.5v1.7l1 .625"/><path d="M21 8.936V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.935"/><path d="M3 9h9.873M8 2v3"/><circle cx="17" cy="17" r="5"/>',
    'shield': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    'list-checks': '<path d="M13 5h8M13 12h8M13 19h8"/><path d="m3 17 2 2 4-4M3 7l2 2 4-4"/>',
    'dollar': '<path d="M12 3v18"/><path d="M17 5H9.5a1 1 0 0 0 0 7h5a1 1 0 0 1 0 7H6"/>',
    'reopen': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    'repeat': '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    'next': '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
    'play': '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
    'pause': '<path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" stroke="none"/>',
    # A level mark beside a figure: a small solid triangle, pointing up (more) or turned down (less).
    'up': '<path d="M12 4.5 20.5 19h-17z" fill="currentColor" stroke="none"/>',
}
# Status glyphs, Supersteward's own (g-<shape>, 16 units, 1.5 px): one per state, coloured by the state, used everywhere
# that state shows. The ring fills as a thing moves along: empty (open), half (in progress, answered), three quarters
# (being checked, sent), a full disc with a check (done, settled). Needs you has a dot at its centre, Stuck an
# exclamation mark, Not checked a dashed ring round its check, Decide later a clock, None of these a slash (each filled
# once pressed).
GLYPHS = {
    'ring': '<circle cx="8" cy="8" r="6.25"/>',
    'needs': '<circle cx="8" cy="8" r="6.25"/><circle cx="8" cy="8" r="2.6" fill="currentColor" stroke="none"/>',
    'half': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.25a3.75 3.75 0 0 1 0 7.5z" fill="currentColor" stroke="none"/>',
    'three': '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.25a3.75 3.75 0 1 1-3.75 3.75H8z" fill="currentColor" stroke="none"/>',
    'done': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="m5.1 8.2 1.95 1.95 3.85-4.1" stroke="#fff" stroke-width="1.6"/>',
    'stuck': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M8 4.6v4.1" stroke="#fff" stroke-width="1.7"/><circle cx="8" cy="11.2" r="1" fill="#fff" stroke="none"/>',
    'unchecked': '<circle cx="8" cy="8" r="6.25" stroke-dasharray="2.75 2.16" stroke-linecap="butt"/><path d="m5.4 8.15 1.75 1.75 3.35-3.6"/>',
    'later': '<circle cx="8" cy="8" r="6.25"/><path d="M8 5v3.2l2.1 1.3"/>',
    'none': '<circle cx="8" cy="8" r="6.25"/><path d="M3.6 12.4l8.8-8.8"/>',
    # Pressed, None of these and Decide later fill: a disc in ink with the mark cut out in the page colour (--g-on).
    'later-on': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M8 4.7v3.6l2.3 1.4" style="stroke:var(--g-on,#fff)" stroke-width="1.6"/>',
    'none-on': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M4.8 11.2l6.4-6.4" style="stroke:var(--g-on,#fff)" stroke-width="1.6"/>',
    'box': '<rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.25"/>',
    'box-on': '<rect x="1" y="1" width="14" height="14" rx="4" fill="currentColor" stroke="none"/><path d="m4.6 8.2 2.2 2.2 4.6-4.8" stroke="#fff" stroke-width="1.7"/>',
}


def sprite():
    """The icons and glyphs, once, as symbols the page draws with <use>."""
    icons = ''.join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v}</symbol>' for k, v in ICONS.items())
    glyphs = ''.join(f'<symbol id="g-{k}" viewBox="0 0 16 16">{v}</symbol>' for k, v in GLYPHS.items())
    return f'<svg class="sprite" aria-hidden="true" focusable="false">{icons}{glyphs}</svg>'


def icon(name):
    return f'<svg class="i" aria-hidden="true"><use href="#i-{name}"/></svg>'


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
        if self.errors:
            print(f'{what}: {len(self.errors)} problem{"s" if len(self.errors) != 1 else ""}')
            for e in self.errors:
                print('  - ' + e)
            sys.exit(1)


def die(msg):
    print('error: ' + msg)
    sys.exit(1)


def read_json(path, what):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        die(f'{what} is missing: {path}')
    except json.JSONDecodeError as e:
        die(f'{what} is not valid JSON ({path}, line {e.lineno}): {e.msg}')


def write_json(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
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


def need_tools(*tools):
    missing = [t for t in tools if not shutil.which(t)]
    if missing:
        die(f'{" and ".join(missing)} not found on PATH. Install ffmpeg (it brings ffprobe): https://ffmpeg.org/download.html')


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


# ---------------------------------------------------------------- config, round, plan, costs, sources

def load_config(d, p):
    cfg = read_json(os.path.join(d, 'config.json'), 'config.json')
    if not isinstance(cfg, dict):
        die('config.json must be an object')
    out = {'title': cfg.get('title') or 'Supersteward', 'subtitle': cfg.get('subtitle') or '', 'lang': cfg.get('lang') or 'en',
           'links': [], 'repo': None, 'limits': {'filmMB': 16, 'stillMB': 6}, 'budgets': {}}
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
                v = float(budgets[k])
                if v <= 0:
                    raise ValueError
                out['budgets'][k] = v
            except (TypeError, ValueError):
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
        return {'type': 'video' if os.path.splitext(src)[1].lower() in VIDEO_EXT else 'image', 'src': src, 'w': 0, 'h': 0}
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
        return {'type': 'video', 'src': src, 'poster': os.path.relpath(poster, d).replace(os.sep, '/'), 'w': w, 'h': h,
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
        return {'type': 'image', 'src': src, 'w': info['w'], 'h': info['h']}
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
        if mode not in MODES:
            p.error(f'{where}: "mode" must be one, many or none')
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
                if o.get('media'):
                    p.error(f'{where}: option "{o["id"]}" has media, but a text card compares words; use kind "look" or "motion" for pictures and films')
                elif not isinstance(text, str) or not text.strip():
                    p.error(f'{where}: option "{o["id"]}" needs "text": the words to compare')
                elif len(text) > TEXT_MAX:
                    p.error(f'{where}: option "{o["id"]}" has {len(text)} characters of text; keep a wording under {TEXT_MAX} (a passage, not a document)')
                else:
                    opts.append({'id': o['id'], 'label': str(o.get('label') or ''), 'type': 'text', 'text': text.strip('\n')})
                continue
            if o.get('text') is not None:
                p.error(f'{where}: option "{o["id"]}" has "text"; words to compare go on a card of kind "text"')
                continue
            m = media_for(d, o, kind, where, cfg, p, check_media)
            if m:
                opts.append({'id': o['id'], 'label': str(o.get('label') or ''), **m})
        choices, choice_ids = [], set()
        for ch in c.get('choices') or []:
            if not isinstance(ch, dict) or not ID.match(str(ch.get('id') or '')) or not str(ch.get('label') or '').strip():
                p.error(f'{where}: every choice needs an "id" and a "label"')
                continue
            if ch['id'] in choice_ids:
                p.error(f'{where}: choice id "{ch["id"]}" is used twice')
                continue
            choice_ids.add(ch['id'])
            choices.append({'id': ch['id'], 'label': str(ch['label'])})
        if mode == 'none' and choices:
            p.error(f'{where}: mode "none" has nothing to pick; remove its choices or use mode "one"')
        if mode != 'none' and not choices and not options:
            p.error(f'{where}: there is nothing to pick; add choices, or use mode "none" for a card that only takes a note')
        pick = c.get('pick', c.get('mine'))
        why = str(c.get('why', c.get('mineWhy')) or '').strip()
        if pick:
            ids = choice_ids if choices else opt_ids
            if mode == 'none':
                p.error(f'{where}: a card with mode "none" cannot carry your pick')
            elif pick not in ids:
                p.error(f'{where}: your pick "{pick}" is not one of its {"choices" if choices else "options"}')
            if not why:
                p.error(f'{where}: your pick needs a "why" (one plain sentence)')
        # How easily the decision can be changed later, and what Claude's pick rests on: one plain grey line under the
        # pick. Never a score or a percentage.
        reversible = c.get('reversible')
        if reversible is not None and reversible not in REVERSIBLE:
            p.error(f'{where}: "reversible" is "easy" (easy to change later) or "hard" (hard to undo)')
            reversible = None
        evidence = c.get('evidence')
        if evidence is not None:
            ev = evidence.strip() if isinstance(evidence, str) else ''
            if not ev or '\n' in ev or len(ev) > EVIDENCE_MAX:
                p.error(f'{where}: "evidence" is one short plain phrase (at most {EVIDENCE_MAX} characters), like "Filmed on the real build" or "Not tested yet"')
                evidence = None
            elif EVIDENCE_SCORE.search(unicodedata.normalize('NFKC', ev)):
                p.error(f'{where}: "evidence" says what the pick rests on in words ("Filmed on the real build"), never a score or a percentage')
                evidence = None
            else:
                evidence = ev
        code = [x for x in (parse_code(e, where, p) for e in (c.get('code') or [])) if x] if isinstance(c.get('code') or [], list) else []
        if c.get('code') is not None and not isinstance(c.get('code'), list):
            p.error(f'{where}: "code" is a list, like ["src/list.js:42", {{"path": "src/Card.swift", "line": 12, "label": "the card"}}]')
        cards.append({'key': f'{rid}--{cid}', 'id': cid, 'kind': kind, 'mode': mode, 'title': str(c.get('title') or ''),
                      'line': str(c.get('line') or ''), 'from': str(c.get('from') or ''),
                      'live': str(c.get('live') or ''), 'options': opts, 'choices': choices,
                      'pick': pick or None, 'why': why, 'code': code, 'work': str(c.get('work') or '') or None,
                      'ref': str(c.get('ref') or c.get('branch') or '') or None,
                      **({'reversible': reversible} if reversible else {}), **({'evidence': evidence} if evidence else {})})
    if not cards and not p.errors:
        p.warn('round.json has no cards; the page will say nothing is waiting')
    if len(cards) > 20:
        p.warn(f'{len(cards)} cards is a long round; the decisions that matter get lost. Keep a round to the cards that need the reviewer')
    return {'id': rid, 'title': str(title), 'subtitle': str(r.get('subtitle') or cfg['subtitle'] or ''), 'cards': cards}


def load_costs(d, p):
    path = os.path.join(d, 'costs.json')
    if not os.path.exists(path):
        return {'rounds': []}
    data = read_json(path, 'costs.json')
    if not isinstance(data, dict) or not isinstance(data.get('rounds', []), list):
        p.error('costs.json needs "rounds": a list (supersteward.py cost start makes one)')
        return {'rounds': []}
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


def fmt_when(t):
    return f'{t.day} {t.strftime("%b")}, {t.strftime("%H:%M")}'


def round_figures(r):
    """What a costs.json round adds up to: wall times, agents, tokens, the weekly limit, money."""
    started, published, answered = (parse_time(r.get(k)) for k in ('started', 'published', 'answered'))
    agents = [a for a in r.get('agents') or [] if isinstance(a, dict)]
    tokens = sum(int(a.get('tokens') or 0) for a in agents)
    minutes = sum(float(a.get('minutes') or 0) for a in agents)
    usage = r.get('weeklyUsage') or {}
    u0, u1 = usage.get('atStart'), usage.get('atAnswer', usage.get('atEnd'))
    return {'started': started, 'published': published, 'answered': answered, 'agents': len(agents), 'tokens': tokens,
            'minutes': minutes, 'u0': u0, 'u1': u1, 'usd': r.get('usd')}


def iso(t):
    return t.isoformat(timespec='minutes') if t else None


def round_record(r, current):
    """One costs.json round, as the page draws it."""
    f = round_figures(r)
    agents = []
    for x in r.get('agents') or []:
        if isinstance(x, dict):
            agents.append({k: x[k] for k in ('name', 'tokens', 'minutes', 'model', 'effort') if x.get(k) is not None})
    return {'id': r.get('round'), 'title': str(r.get('title') or r.get('round') or 'A round'), 'current': current,
            'started': iso(f['started']), 'published': iso(f['published']), 'answered': iso(f['answered']),
            'tokens': f['tokens'], 'agentMinutes': round(f['minutes'], 1), 'agents': agents,
            'usageStart': f['u0'] if isinstance(f['u0'], (int, float)) else None,
            'usageEnd': f['u1'] if isinstance(f['u1'], (int, float)) else None,
            'usd': f['usd'] if isinstance(f['usd'], (int, float)) else None, 'note': str(r.get('notes') or r.get('note') or '')}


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
        for x in data['items']:
            where = f'work.json: "{x.get("id")}"' if isinstance(x, dict) else 'work.json'
            if not isinstance(x, dict) or not ID.match(str(x.get('id') or '')) or not str(x.get('title') or '').strip():
                p.error(f'{where}: every item needs an id (letters, digits, - and _) and a title')
            elif x.get('status') not in WORK_STATUS:
                p.error(f'{where}: status must be one of {", ".join(WORK_STATUS)}')
            elif (x.get('who') or {}).get('kind') not in (None,) + WHO_KINDS:
                p.error(f'{where}: who.kind must be one of {", ".join(WHO_KINDS)}')
    return data


WORK_FIELDS = ('id', 'title', 'status', 'round', 'who', 'model', 'effort', 'context', 'tokens', 'minutes', 'git', 'started',
               'updated', 'note', 'summary', 'next', 'checks', 'findings', 'reopened', 'code')


def decision_stats(d):
    """What the answered rounds add up to: decisions asked and answered, picks that went with Claude's, "None of these",
    answers that were a note instead of a pick, decisions left for later, and decisions asked again in a later round
    (the same card id). Counts, not scores."""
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
        for c in data.get('cards') or []:
            if not isinstance(c, dict) or not c.get('id'):
                continue
            seen.setdefault(c['id'], {'title': str(c.get('title') or c['id']), 'rounds': 0})['rounds'] += 1
            if c.get('mode', 'one') == 'none':
                continue
            st['asked'] += 1
            a = answers.get(c['id']) if isinstance(answers.get(c['id']), dict) else {}
            picks = [x.get('id') for x in a.get('picked') or [] if isinstance(x, dict)]
            noted = bool(a.get('note') or a.get('optionNotes'))
            verdict = a.get('verdict')
            if verdict == 'later':                     # put off: not answered yet
                st['later'] += 1
                continue
            if picks or noted or verdict == 'none':
                st['answered'] += 1
            if verdict == 'none':
                st['noneFit'] += 1
                if c.get('pick'):                      # none of the options, Claude's pick among them
                    st['withPick'] += 1
            elif picks:
                st['picked'] += 1
                if c.get('pick'):                      # only a card with Claude's pick can go with it
                    st['withPick'] += 1
                    st['matched'] += 1 if c['pick'] in picks else 0
            elif noted:
                st['noteOnly'] += 1
    rework = [{'id': k, 'title': v['title'], 'rounds': v['rounds']} for k, v in seen.items() if v['rounds'] > 1]
    st['reworkCount'], st['rework'] = len(rework), rework[:10]
    return st


def work_links(x, root, repo, cache=None):
    """A piece of work as the page shows it: its changed files and its own code links. A file links to the host only
    where the host has it: at the commit the remote holds for the branch (or the base, once merged), so a file added
    in commits not pushed yet shows without a link, as only on this computer."""
    x = {k: x[k] for k in WORK_FIELDS if k in x}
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


def progress_data(d, cfg, rnd, costs, work):
    """Everything Work and Insights draw: work in flight, each round's time and cost, this week's limit, budgets and
    the answered rounds. The page shows this as built, and the same record from the db (supersteward.py sync) when newer."""
    root = git(['rev-parse', '--show-toplevel'], d)
    repo = repo_web(root, cfg)
    rounds = [round_record(r, r.get('round') in (rnd['id'], rnd['title'])) for r in costs.get('rounds') or [] if isinstance(r, dict)]
    cache = {}
    items = [work_links(x, root, repo, cache) for x in work.get('items') or [] if isinstance(x, dict) and x.get('id')]
    weekly = costs.get('weekly') if isinstance(costs.get('weekly'), dict) else None
    # To the second: the page takes a live record only when it is newer than the copy it was built with.
    updated = dt.datetime.now().astimezone().isoformat(timespec='seconds')
    return {'updated': updated, 'round': rnd['id'], 'rounds': rounds[-30:], 'work': items[-60:], 'weekly': weekly,
            'budgets': cfg['budgets'], 'decisions': decision_stats(d), 'settled': settled_sends(d, rnd['id']),
            'note': str(costs.get('note') or '')}


def settled_sends(d, rid):
    """This round's sends Claude has replied to or resolved: {card id: the send's time in ms}, from
    rounds/<round>-answered.json. The page shows Settled on a card only when its last send is no newer than this."""
    path = os.path.join(d, 'rounds', f'{rid}-answered.json')
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}
    marks = (data.get('answered') or {}).get('settled') if isinstance(data, dict) else None
    return {k: v for k, v in marks.items() if isinstance(k, str) and send_time(v)} if isinstance(marks, dict) else {}


def send_time(v):
    """A send's time in ms as the page saves it, or 0: never a flag, an infinity or text."""
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v > 0 else 0


def search_text(cfg):
    return ('A review page for work done with Claude: decisions to answer with films, pictures and Claude\'s pick, notes typed '
            'or spoken and improved by Claude, sent back in one go; the work in progress with its branches, pull requests, '
            'changed files and checks; and the time, tokens and weekly limit each round took. Like a design review and a '
            'usage dashboard in one.\n')


# ---------------------------------------------------------------- build

def build(d, quiet=False):
    d = os.path.abspath(d)
    if not os.path.isdir(d):
        die(f'{d} is not a folder; start one with: supersteward.py init {d}')
    need_tools('ffmpeg', 'ffprobe')
    p = Problems()
    cfg = load_config(d, p)
    rnd = load_round(d, cfg, p)
    costs = load_costs(d, p)
    work = load_work(d, p)
    known = {x.get('id'): x for x in work.get('items') or [] if isinstance(x, dict)}
    for c in rnd['cards']:
        if c.get('work') and c['work'] not in known:
            p.error(f'card "{c["id"]}": work "{c["work"]}" is not in work.json')
    if not any(isinstance(r, dict) and r.get('round') in (rnd['id'], rnd['title']) for r in costs.get('rounds') or []):
        p.warn(f'no time and cost entry for {rnd["id"]}; at the start of each round run: supersteward.py cost {d} start')
    p.stop_if_any()

    # What the artifact must hold, checked against its 512-file cap before anything is written.
    refs = {}
    for c in rnd['cards']:
        for o in c['options']:
            for key in ('src', 'poster'):
                if o.get(key):
                    refs[o[key]] = os.path.join(d, o[key])
    artifact_files = len(refs) + 1
    if artifact_files > ARTIFACT_MAX_FILES:
        die(f'the page needs {artifact_files} files and an artifact holds at most {ARTIFACT_MAX_FILES}; show fewer options')

    def piece(name):
        with open(os.path.join(TEMPLATE, name), encoding='utf-8') as f:
            return f.read()
    progress = progress_data(d, cfg, rnd, costs, work)
    # Code links open on the repository's host: at the card's ref, else its piece of work's branch, else the
    # repository's branch; a branch the remote doesn't have yet is marked as only on this computer.
    root = git(['rev-parse', '--show-toplevel'], d)
    repo = repo_web(root, cfg)
    base_ref = (repo or {}).get('branch') or (default_base(root) if root else 'main')
    cards, link_cache = [], {}
    for c in rnd['cards']:
        wg = (known.get(c.get('work')) or {}).get('git') or {}
        merged = bool(wg.get('merged')) or ((wg.get('pr') or {}).get('state') == 'MERGED')
        ref = c.get('ref') or ((wg.get('base') or base_ref) if merged else wg.get('branch')) or base_ref
        pushed = (True if merged else bool(wg.get('pushed'))) if wg.get('branch') and not c.get('ref') else None
        cards.append({**{k: v for k, v in c.items() if k not in ('ref', 'work')},
                      'code': [resolve_code(e, root, repo, e.get('ref') or ref, None if e.get('ref') else pushed, link_cache) for e in c.get('code') or []]})
    data = {'round': {'id': rnd['id'], 'title': rnd['title']}, 'cards': cards, 'progress': progress}
    data_json = json.dumps(data, ensure_ascii=False).replace('<', '\\u003c')
    links = ''.join(f'<a href="{esc(l["url"])}" target="_blank" rel="noopener">{esc(l["label"])}{icon("out")}</a>' for l in cfg['links'])
    subtitle = f'<p class="sub">{esc(rnd["subtitle"])}</p>' if rnd['subtitle'] else ''
    waiting = sum(1 for c in rnd['cards'] if c['mode'] != 'none')
    fills = {
        'lang': esc(cfg['lang']), 'title': esc(cfg['title']), 'heading': esc(cfg['title']), 'search': esc(search_text(cfg).strip()),
        'subtitle': subtitle, 'round_title': esc(rnd['title']), 'links': f'<nav class="links" aria-label="Links">{links}</nav>' if links else '',
        # The page ships without its notes to the reader: CSS comments, and the script's whole-line comments (the
        # template keeps them).
        'n_waiting': str(waiting or ''), 'css': re.sub(r'/\*.*?\*/\s*', '', piece('page.css'), flags=re.S), 'data': data_json,
        'js': re.sub(r'^[ \t]*//[^\n]*\n', '', piece('page.js'), flags=re.M), 'sprite': sprite(),
        **{f'icon_{k}': icon(k) for k in ('send', 'x', 'prev', 'chev', 'play', 'inbox', 'layers', 'gauge', 'check', 'note')},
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
    os.makedirs(out_dir, exist_ok=True)
    index = os.path.join(out_dir, 'index.html')
    with open(index, 'w', encoding='utf-8') as f:
        f.write(page)
    write_json(os.path.join(out_dir, 'progress.json'), progress)
    page_entry, page_bytes = {'as': 'index.html', 'path': index}, os.path.getsize(index)
    batches, cur, cur_bytes = [], [], 0
    if new_artifact:                     # a new artifact needs index.html in its first call
        cur, cur_bytes = [page_entry], page_bytes
    for k, v in sorted(changed.items()):
        size = os.path.getsize(v)
        if cur and (len(cur) >= CALL_MAX_FILES or cur_bytes + size > CALL_MAX_BYTES):
            batches.append(cur)
            cur, cur_bytes = [], 0
        cur.append({'as': k, 'path': v})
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
    plan = {'built': now_iso(), 'round': rnd['id'], 'title': rnd['title'], 'slug': state.get('slug'), 'url': state.get('url'),
            'newArtifact': new_artifact, 'calls': calls, 'keep': sorted(list(refs) + ['index.html']),
            'artifactFiles': artifact_files, 'peakFiles': len(existing | set(refs) | {'index.html'}) if not remove_first else max(len(existing), artifact_files)}
    write_json(os.path.join(out_dir, 'publish.json'), plan)
    if quiet:
        return plan
    send = sum(os.path.getsize(v) for v in changed.values())
    films = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'video')
    stills = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'image')
    texts = sum(1 for c in rnd['cards'] for o in c['options'] if o['type'] == 'text')
    n_rounds, n_work = len(costs.get('rounds') or []), len(work.get('items') or [])
    n_code = sum(len(c.get('code') or []) for c in rnd['cards'])
    print(f'Built {show(index)} ({os.path.getsize(index) // 1024} KB): {rnd["title"]}, {len(rnd["cards"])} cards '
          f'({films} film{"s" if films != 1 else ""}, {stills} still{"s" if stills != 1 else ""}, '
          + (f'{texts} wording{"s" if texts != 1 else ""}, ' if texts else '') + f'{n_code} code link{"s" if n_code != 1 else ""}), '
          f'{n_work} piece{"s" if n_work != 1 else ""} of work, {n_rounds} round{"s" if n_rounds != 1 else ""} of time and cost')
    print(f'Media: {len(refs)} files, {len(changed)} to send ({send / 1e6:.1f} MB), {len(remove)} to remove. '
          f'The artifact will hold {artifact_files} of {ARTIFACT_MAX_FILES} files.')
    if artifact_files > 400:
        print(f'warning: {artifact_files} files is close to the {ARTIFACT_MAX_FILES}-file cap')
    if remove_first:
        print('note: the old files are removed in a first call of their own, so the artifact never passes its cap')
    print(f'Publish: {len(calls)} call{"s" if len(calls) != 1 else ""} with publish_files, in order'
          + (' (a new artifact: the first call creates it)' if new_artifact else '') + f'; see {show(os.path.join(out_dir, "publish.json"))}')
    return plan


def read_published(d):
    path = os.path.join(d, 'published.json')
    if not os.path.exists(path):
        return {'slug': None, 'url': None, 'files': {}}
    data = read_json(path, 'published.json')
    return {'slug': data.get('slug'), 'url': data.get('url'), 'files': data.get('files') or {}}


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
    if a.slug:
        state['slug'] = a.slug
    if a.url:
        state['url'] = a.url
    state['round'] = plan.get('round')
    state['publishedAt'] = now_iso()
    write_json(os.path.join(d, 'published.json'), state)
    print(f'Remembered {len(files)} media files' + (f' on {state["slug"]}' if state.get('slug') else '') + '.')
    if not a.no_cost:
        costs = cost_load(d)
        r = cost_round(costs, plan.get('round'), plan.get('title'))
        if r is not None and not r.get('published'):
            r['published'] = now_iso()
            write_json(os.path.join(d, 'costs.json'), costs)
            print(f'Time and cost: {plan.get("round")} published at {r["published"]}.')


def json_values(text):
    """Every JSON value in a saved tool result: the whole text, or each value that starts a line (JSON lines, a
    pretty-printed list after a line of words, a summary line before the documents)."""
    try:
        return [json.loads(text)]
    except json.JSONDecodeError:
        pass
    dec, out, pos = json.JSONDecoder(), [], 0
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

def db_docs(path):
    """Documents from a saved db_query result: its JSON lines ({id, data, version}), a list, {docs|documents|results: [...]},
    or flat documents with their fields beside the id."""
    with open(path, encoding='utf-8') as f:
        text = f.read()
    found = []
    for value in json_values(text):
        if isinstance(value, dict):
            inner = next((value[k] for k in ('docs', 'documents', 'results', 'items') if isinstance(value.get(k), list)), None)
            found.extend(inner if inner is not None else [value])
        elif isinstance(value, list):
            found.extend(value)
    docs = []
    for x in found:
        if not isinstance(x, dict) or not isinstance(x.get('id'), str):
            continue
        data = x['data'] if isinstance(x.get('data'), dict) else {k: v for k, v in x.items() if k not in ('id', 'version', 'updatedAt', 'path')}
        if 'picks' in data or 'note' in data or 'notes' in data:
            docs.append({'id': x['id'], **data})
    return docs, bool(text.strip())


def stamp(ms):
    try:
        return dt.datetime.fromtimestamp(float(ms) / 1000).astimezone().isoformat(timespec='minutes') if ms else None
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def norm(text):
    """Words only, as the page compares them: case and punctuation don't count."""
    return re.sub(r'\s+', ' ', re.sub(r'[^\w\s]|_', '', str(text or '').lower())).strip()


def unheard(spoken, *texts):
    """Dictated phrases the note no longer contains (corrected since), as the page's message picks them."""
    said = '\n'.join(norm(t) for t in texts)
    return [t for t in spoken or [] if norm(t) and norm(t) not in said]


def words_lines(entry):
    out = ''
    if entry.get('rawNote') and norm(entry['rawNote']) != norm(entry.get('note')):
        out += f'\n    their words: {entry["rawNote"]}'
    extra = unheard(entry.get('spoken'), entry.get('note'), entry.get('rawNote'))
    if extra:
        out += f'\n    dictated: {" / ".join(extra)}'
    return out


def cmd_answered(a):
    d = os.path.abspath(a.dir)
    p = Problems()
    cfg = load_config(d, p)
    raw = read_json(os.path.join(d, 'round.json'), 'round.json')
    raw = {'cards': raw} if isinstance(raw, list) else raw
    rnd = load_round(d, cfg, p, check_media=False)
    p.warnings = []
    p.stop_if_any('ROUND HAS PROBLEMS')
    by_key = {c['key']: c for c in rnd['cards']}
    answers, digest = {}, []
    docs, nonempty = db_docs(a.db)
    if nonempty and not docs:
        die('found no answer records in that file; save the db_query result for collection "answers" as it came, and try again. Nothing was changed.')
    for doc in docs:
        key = doc.get('id') or ''
        c = by_key.get(key)
        if not c and doc.get('round') == rnd['id']:
            c = next((x for x in rnd['cards'] if x['id'] == doc.get('card')), None)
        if not c:
            continue
        label = {o['id']: o['label'] or o['id'] for o in c['options']}
        label.update({ch['id']: ch['label'] for ch in c['choices']})
        strs = lambda o: {k: v for k, v in o.items() if isinstance(v, str)} if isinstance(o, dict) else {}
        lst = lambda v: [v] if isinstance(v, str) else [x for x in v if isinstance(x, str)] if isinstance(v, list) else []
        doc = {**doc, 'notes': strs(doc.get('notes')), 'rawNotes': strs(doc.get('rawNotes')), 'note': doc.get('note') if isinstance(doc.get('note'), str) else '',
               'rawNote': doc.get('rawNote') if isinstance(doc.get('rawNote'), str) else '', 'spokenNote': lst(doc.get('spokenNote')),
               'spokenNotes': {k: lst(v) for k, v in doc.get('spokenNotes').items()} if isinstance(doc.get('spokenNotes'), dict) else {}}
        picks = [x for x in doc.get('picks') or [] if isinstance(x, str)] if isinstance(doc.get('picks'), list) else []
        entry = {'picked': [{'id': x, 'label': label.get(x, x)} for x in picks]}
        if doc.get('verdict') in ('none', 'later'):
            entry['verdict'] = doc['verdict']          # "None of these", or "Decide later"
            entry['picked'] = []
        if str(doc.get('note') or '').strip():
            entry['note'] = doc['note']
        if doc.get('rawNote'):
            entry['rawNote'] = doc['rawNote']
        if doc.get('spokenNote'):
            entry['spoken'] = doc['spokenNote']
        opt_notes = {}
        for oid, text in (doc.get('notes') or {}).items():
            if str(text).strip():
                n = {'label': label.get(oid, oid), 'note': text}
                if (doc.get('rawNotes') or {}).get(oid):
                    n['rawNote'] = doc['rawNotes'][oid]
                if (doc.get('spokenNotes') or {}).get(oid):
                    n['spoken'] = doc['spokenNotes'][oid]
                opt_notes[oid] = n
        if opt_notes:
            entry['optionNotes'] = opt_notes
        entry['updatedAt'], entry['sentAt'] = stamp(doc.get('updatedAt')), stamp(doc.get('sentAt'))
        answers[c['id']] = entry
        lines = [f'{c["title"]} [{c["id"]}]']
        if entry.get('verdict') == 'none':
            lines.append('  none of these' + (f'   (your pick was {label.get(c["pick"], c["pick"])})' if c.get('pick') else ''))
        elif entry.get('verdict') == 'later':
            lines.append('  decide later')
        if entry['picked']:
            lines.append('  picked: ' + ', '.join(x['label'] for x in entry['picked']) + (f'   (your pick was {label.get(c["pick"], c["pick"])})' if c.get('pick') else ''))
        for n in opt_notes.values():
            lines.append(f'  on {n["label"]}: {n["note"]}' + words_lines(n))
        if entry.get('note'):
            lines.append(f'  note: {entry["note"]}' + words_lines(entry))
        if len(lines) > 1:
            digest.append('\n'.join(lines))
    summary = {}
    if a.summary:
        summary = read_json(a.summary, 'the summary file')
        if not isinstance(summary, dict):
            die('the summary file must be {"<card id>": "what they decided, in a few words"}')
        for cid, text in summary.items():
            if cid not in {c['id'] for c in rnd['cards']}:
                die(f'the summary names card "{cid}", which is not in this round')
            answers.setdefault(cid, {})['summary'] = text
    if docs and not digest and not a.summary:
        die(f'none of those records are for {rnd["id"]} ({rnd["title"]}); check the round, or query the db with round == "{rnd["id"]}". Nothing was changed.')
    os.makedirs(os.path.join(d, 'rounds'), exist_ok=True)
    path = os.path.join(d, 'rounds', f'{rnd["id"]}-answered.json')
    before = read_json(path, 'the saved answers') if os.path.exists(path) else {}
    was = before.get('answered') if isinstance(before.get('answered'), dict) else {}
    # Where this thread stands: open (saved, not replied to yet) unless --status says otherwise. Only a status given with
    # --status for this same thread carries over to a run without it; nothing else does (0.3 wrote "replied" when no
    # status was given, so its files, and every other thread, start as open).
    thread = a.thread or was.get('thread')
    kept = was.get('status') if thread and was.get('statusFor') == thread and was.get('status') in ('open', 'replied', 'resolved') else None
    status = a.status or kept or 'open'
    status_for = thread if a.status else was.get('statusFor') if kept else None
    # Settled on the page: each card's send in this file that Claude has now replied to or resolved, by the send's time
    # (a later send of the same card isn't settled until Claude settles it too). Only an explicit --status replied or
    # resolved adds to it: saving the answers before replying never makes them look answered. A card left for later
    # isn't settled: it went along with the send, and Claude doesn't act on it.
    settled = {k: send_time(v) for k, v in (was.get('settled') or {}).items() if send_time(v)} if isinstance(was.get('settled'), dict) else {}
    newly = []
    if a.status in ('replied', 'resolved'):
        for doc in docs:
            c = by_key.get(doc.get('id') or '') or (next((x for x in rnd['cards'] if x['id'] == doc.get('card')), None) if doc.get('round') == rnd['id'] else None)
            sent = send_time(doc.get('sentAt'))
            if c and doc.get('verdict') != 'later' and sent > settled.get(c['id'], 0):
                settled[c['id']] = sent
                newly.append(c['id'])
    # The db holds the latest of every card it has; a card it no longer shows keeps what was saved before.
    for cid, entry in (before.get('answers') or {}).items():
        if cid not in answers:
            answers[cid] = entry
    has = lambda e: bool(e.get('picked') or e.get('verdict') or e.get('note') or e.get('optionNotes') or e.get('summary'))
    later = [c['id'] for c in rnd['cards'] if (answers.get(c['id']) or {}).get('verdict') == 'later']
    answered = [c['id'] for c in rnd['cards'] if has(answers.get(c['id']) or {}) and c['id'] not in later]
    unanswered = [c['id'] for c in rnd['cards'] if c['id'] not in answered and c['id'] not in later]
    out = dict(raw)
    out['id'], out['title'] = rnd['id'], rnd['title']
    first = was.get('at')
    out['answered'] = {'at': first or now_iso(), 'updatedAt': now_iso(), 'thread': thread,
                       'status': status, 'statusFor': status_for, 'note': a.note, 'settled': settled}
    out['answers'] = answers
    write_json(path, out)
    print('\n\n'.join(digest) if digest else 'No new answers in that file for this round.')
    print(f'\nSaved {show(path)}: {len(answered)} of {len(rnd["cards"])} cards answered' + (f', {len(later)} left for later ({", ".join(later)})' if later else '') + '.'
          + (f' No answer yet: {", ".join(unanswered)}.' if unanswered else ''))
    if newly:
        print(f'Settled on the page once you sync: {", ".join(newly)}. Run: supersteward.py sync {a.dir}, then db_write "progress/now".')
    elif a.status in ('replied', 'resolved'):
        print('Nothing new to mark settled: no card in that file has a send newer than what was settled before.')
    elif status == 'open':
        print('Status: open. After you reply in the thread, run this again with the same file and --status replied, then sync: '
              'the page then shows those answers as Settled.')
    if not a.no_cost:
        costs = cost_load(d)
        r = cost_round(costs, rnd['id'], rnd['title'])
        if r is not None and not r.get('answered'):
            r['answered'] = now_iso()
            write_json(os.path.join(d, 'costs.json'), costs)
            print(f'Time and cost: {rnd["id"]} answered at {r["answered"]}. Add the weekly limit with: supersteward.py cost {a.dir} answered --usage <percent>')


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


def cmd_cost(a):
    d = os.path.abspath(a.dir)
    costs = cost_load(d)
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
            if f['started'] and f['published']:
                parts.append('prepared ' + fmt_minutes((f['published'] - f['started']).total_seconds() / 60))
            if f['published'] and f['answered']:
                parts.append('answered after ' + fmt_minutes((f['answered'] - f['published']).total_seconds() / 60))
            if f['agents']:
                parts.append(f'{f["agents"]} agent{"s" if f["agents"] != 1 else ""}, {fmt_tokens(f["tokens"])} tokens, {fmt_minutes(f["minutes"])} agent time')
            if f['u0'] is not None:
                parts.append(f'weekly {f["u0"]:g}%' + (f' → {f["u1"]:g}%' if f['u1'] is not None else ''))
            if f['usd'] is not None:
                parts.append(f'${f["usd"]}')
            print(' · '.join(parts))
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
        if r is None:
            r = {'round': rid, 'title': a.title or rid, 'started': at, 'agents': []}
            costs['rounds'].append(r)
        else:
            if a.at or not r.get('started'):
                r['started'] = at
            else:
                print(f'{rid} started at {r["started"]}; kept (give --at to change it)')
            if a.title:
                r['title'] = a.title
        if a.usage is not None:
            r.setdefault('weeklyUsage', {})['atStart'] = a.usage
    else:
        if r is None:
            die(f'no time and cost entry for {rid}; start it first: supersteward.py cost {a.dir} start --round {rid}')
        if a.action == 'agent':
            if not a.name or a.tokens is None:
                die('an agent needs --name and --tokens (total_tokens from its task notification)')
            entry = {'name': a.name, 'tokens': a.tokens}
            if a.minutes is not None:
                entry['minutes'] = round(a.minutes, 1)
            if a.model:
                entry['model'] = a.model
            if a.effort:
                entry['effort'] = a.effort
            r.setdefault('agents', []).append(entry)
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
    if a.usd is not None:
        r['usd'] = a.usd
    write_json(os.path.join(d, 'costs.json'), costs)
    f = round_figures(r)
    print(f'{rid}: {f["agents"]} agent{"s" if f["agents"] != 1 else ""}, {fmt_tokens(f["tokens"])} tokens'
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


def git_state(root, g, use_github=True):
    """What git says about a piece of work's branch and folder, in plain fields the page turns into words."""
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
            status = git(['status', '--porcelain'], full)
            g['dirty'] = len([ln for ln in (status or '').splitlines() if ln.strip()]) if status is not None else None
        else:
            g['folder'] = 'gone'
    if not branch:
        return g
    g['branch'] = branch
    head = git(['rev-parse', '--verify', '--quiet', f'refs/heads/{branch}'], root)
    g['exists'] = bool(head)
    if head:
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
            gone = set((git(['diff', '--name-only', '-z', '-M', '--diff-filter=D', f'{base_ref}...{branch}'], root) or '').split('\0'))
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
                    files.append({'path': path, 'added': int(parts[0]) if parts[0].isdigit() else None,
                                  'removed': int(parts[1]) if parts[1].isdigit() else None, **({'gone': True} if path in gone else {})})
            if files:
                g['changes'] = {'files': len(files), 'added': sum(f['added'] or 0 for f in files),
                                'removed': sum(f['removed'] or 0 for f in files), 'list': files[:40]}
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


def friendly_model(m):
    """claude-opus-5-5 → Opus 5.5; anything else as given."""
    mm = re.match(r'^claude-([a-z]+)-(\d+)(?:-(\d+))?', str(m or ''))
    return f'{mm.group(1).capitalize()} {mm.group(2)}' + (f'.{mm.group(3)}' if mm.group(3) else '') if mm else m


def cmd_work(a):
    d = os.path.abspath(a.dir)
    data = load_work(d)
    items = data['items']
    if a.action == 'show':
        for x in items:
            g = x.get('git') or {}
            who = x.get('who') or {}
            bits = [f'[{x.get("status")}] {x.get("title")} ({x.get("id")})', f'{who.get("kind") or "?"} {who.get("name") or ""}'.strip()]
            if x.get('model') or x.get('effort'):
                bits.append(' '.join(str(v) for v in (x.get('model'), x.get('effort') and f'{x["effort"]} effort') if v))
            if g.get('branch'):
                bits.append(f'branch {g["branch"]}' + (f', {g["ahead"]} not pushed' if g.get('ahead') else '') + (f', {g["dirty"]} uncommitted' if g.get('dirty') else '')
                            + (f', PR #{g["pr"]["number"]} {g["pr"]["state"].lower()}' if g.get('pr') else '') + (', merged' if g.get('merged') else ''))
            print(' · '.join(bits))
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
                x['git'] = git_state(root, x.get('git'), not a.no_github)
                done += 1
        if a.id and not done:
            die(f'no work called {a.id} with a branch or folder to read')
        write_json(os.path.join(d, 'work.json'), data)
        print(f'Read the git state of {done} piece{"s" if done != 1 else ""} of work.')
        return
    if not a.id:
        die('give the work an --id (letters, digits, - and _)')
    x = next((i for i in items if i.get('id') == a.id), None)
    if a.action == 'remove':
        if x is None:
            die(f'no work called {a.id}')
        items.remove(x)
        write_json(os.path.join(d, 'work.json'), data)
        print(f'Removed {a.id}.')
        return
    if a.action == 'add':
        if x is not None:
            die(f'{a.id} is already logged; change it with: supersteward.py work {a.dir} update --id {a.id} ...')
        if not ID.match(a.id) or not a.title:
            die('a new piece of work needs an --id (letters, digits, - and _) and a --title in plain words')
        x = {'id': a.id, 'title': a.title, 'status': a.status or 'working', 'started': now_iso()}
        items.append(x)
    elif x is None:
        die(f'no work called {a.id}; add it first: supersteward.py work {a.dir} add --id {a.id} --title "..."')
    if a.title:
        x['title'] = a.title
    if a.status:
        x['status'] = a.status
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
    if a.checks_run is not None or a.checks_passed is not None:
        ck = dict(x.get('checks') or {})
        if a.checks_run is not None:
            ck['run'] = a.checks_run
        if a.checks_passed is not None:
            ck['passed'] = a.checks_passed
        if not isinstance(ck.get('run'), int) or not isinstance(ck.get('passed'), int) or not 0 <= ck['passed'] <= ck['run']:
            die('checks need both --checks-run and --checks-passed, with passed no more than run')
        x['checks'] = ck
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
        x['git'] = git_state(root, g, not a.no_github) if root and (g.get('branch') or g.get('worktree')) else g
    x['updated'] = now_iso()
    write_json(os.path.join(d, 'work.json'), data)
    gg = x.get('git') or {}
    print(f'{x["id"]}: {x["status"]}' + (f', {x["who"].get("kind")} {x["who"].get("name", "")}' if x.get('who') else '')
          + (f', branch {gg["branch"]}' if gg.get('branch') else '') + (', merged' if gg.get('merged') else '')
          + (f', {gg["ahead"]} commit(s) only on this computer' if gg.get('ahead') and not gg.get('pushed') else ''))


def cmd_sync(a):
    """Write out/progress.json: the record the page shows live from its db (collection "progress", document "now")."""
    d = os.path.abspath(a.dir)
    p = Problems()
    cfg = load_config(d, p)
    raw = read_json(os.path.join(d, 'round.json'), 'round.json')
    raw = {'cards': raw} if isinstance(raw, list) else raw
    rnd = {'id': round_id(raw), 'title': str(raw.get('title') or raw.get('round') or round_id(raw))}     # half-written cards don't matter here
    costs, work = load_costs(d, p), load_work(d, p)
    p.warnings = []
    p.stop_if_any('CANNOT SYNC')
    rec = progress_data(d, cfg, rnd, costs, work)
    os.makedirs(os.path.join(d, 'out'), exist_ok=True)
    path = os.path.join(d, 'out', 'progress.json')
    write_json(path, rec)
    size = os.path.getsize(path)
    print(f'Wrote {show(path)} ({size // 1024 + 1} KB): {len(rec["work"])} pieces of work, {len(rec["rounds"])} rounds'
          + (f', {len(rec["settled"])} answers settled.' if rec.get('settled') else '.'))
    print('Put it on the page: db_get "progress/now" for its version (none the first time), then db_write one op:')
    print('  {"op": "set", "path": "progress/now", "data": <the file\'s JSON>, "ifVersion": <that version, left out the first time>}')
    if size > 400_000:
        print('warning: that is large for one db document; keep fewer rounds or work items in costs.json and work.json')


# ---------------------------------------------------------------- doctor

def cmd_doctor(a):
    """What this computer has, in plain words, and what to install for anything missing."""
    mac, linux = sys.platform == 'darwin', sys.platform.startswith('linux')
    install = {'ffmpeg': 'brew install ffmpeg' if mac else 'sudo apt install ffmpeg' if linux else 'winget install ffmpeg',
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


def cmd_example(a):
    need_tools('ffmpeg', 'ffprobe')
    enc = ffmpeg_encoder()
    copy_files(EXAMPLE, a.dir, ['config.json', 'round.json', 'costs.json', 'work.json'])
    shutil.copytree(os.path.join(EXAMPLE, 'rounds'), os.path.join(a.dir, 'rounds'), dirs_exist_ok=True)   # two answered rounds, for Insights
    write_gitignore(a.dir)
    media = os.path.join(a.dir, 'media')
    os.makedirs(media, exist_ok=True)
    W, H, D = 390, 844, 2.4
    paper, line, soft, ink, blue = '0xF2F2F5', '0xDCDCE2', '0xC9C9D0', '0x1D1D1F', '0x2F6FEB'

    def screen(header=None, gap=20, pad=20, x0=0, top=None):
        boxes = [f'drawbox=x={x0}:y=0:w={W}:h=100:color={header or "0xFFFFFF"}:t=fill',
                 f'drawbox=x={x0}:y=100:w={W}:h=1:color={line}:t=fill',
                 f'drawbox=x={x0 + 20}:y=58:w=150:h=16:color={"0xFFFFFF" if header else ink}:t=fill',
                 f'drawbox=x={x0 + 310}:y=52:w=60:h=28:color={"0xFFFFFF@0.85" if header else blue}:t=fill']
        y = top or 120 + gap
        while y + 120 < H:
            hgt = 150 if gap > 15 else 132
            boxes += [f'drawbox=x={x0 + pad}:y={y}:w={W - 2 * pad}:h={hgt}:color=0xFFFFFF:t=fill',
                      f'drawbox=x={x0 + pad + 16}:y={y + 18}:w=40:h=40:color={soft}:t=fill',
                      f'drawbox=x={x0 + pad + 70}:y={y + 22}:w=150:h=13:color={ink}@0.85:t=fill',
                      f'drawbox=x={x0 + pad + 70}:y={y + 44}:w=100:h=10:color={soft}:t=fill',
                      f'drawbox=x={x0 + pad + 16}:y={y + 76}:w={W - 2 * pad - 32}:h=10:color={line}:t=fill',
                      f'drawbox=x={x0 + pad + 16}:y={y + 96}:w={W - 2 * pad - 80}:h=10:color={line}:t=fill']
            y += hgt + gap
        return ','.join(boxes)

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
        'spacing': f'color=c=0xE4E4E9:s={2 * W + 40}x{H},{screen(gap=24, pad=20)},{screen(gap=10, pad=12, x0=W + 40)}',
    }
    for name, graph in stills.items():
        out = os.path.join(media, name + '.png')
        try:
            gen(['-f', 'lavfi', '-i', graph, '-frames:v', '1', out])
        except RuntimeError as e:
            die(f'could not make {name}.png: {e}')
        print(f'wrote {show(out)}')
    print(f'\nExample ready. Build it with: supersteward.py build {a.dir}')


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
    s = sub.add_parser('build', help='check the round and build the page')
    s.add_argument('dir')
    s.set_defaults(fn=lambda a: build(a.dir))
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
    s.add_argument('--thread', help='the comment thread the answers came in')
    s.add_argument('--summary', help='a JSON file {"<card id>": "what they decided"}')
    s.add_argument('--status', choices=('open', 'replied', 'resolved'),
                   help='open: saved, not replied yet (where each thread starts; a status given before for the same thread carries over); '
                        'replied or resolved: Claude replied in the thread or resolved it, so the sends in this file show as Settled on the '
                        'page after the next sync (never a card left for later)')
    s.add_argument('--note', default='', help='anything still open, in a few words')
    s.add_argument('--no-cost', action='store_true', help='leave costs.json alone')
    s.set_defaults(fn=cmd_answered)
    s = sub.add_parser('cost', help='log a round’s time and cost')
    s.add_argument('dir')
    s.add_argument('action', choices=('start', 'agent', 'published', 'answered', 'usage', 'note', 'show'))
    s.add_argument('--round', help='round id (default: the round in round.json, or the last one logged)')
    s.add_argument('--title', help='round title, at start')
    s.add_argument('--usage', type=float, help='weekly limit used, in percent (from get_usage or /usage)')
    s.add_argument('--resets', help='with usage: when the weekly limit resets (ISO time)')
    s.add_argument('--name', help='agent name')
    s.add_argument('--tokens', type=int, help='agent total tokens, from its task notification')
    s.add_argument('--minutes', type=float, help='agent minutes, from its task notification')
    s.add_argument('--model', help='agent model, e.g. "Opus 5.5"')
    s.add_argument('--effort', help='agent effort: low, medium, high, xhigh or max')
    s.add_argument('--usd', type=float, help='money spent on the round, where you know it')
    s.add_argument('--text', help='a note on the round')
    s.add_argument('--at', help='an ISO time instead of now')
    s.set_defaults(fn=cmd_cost)
    s = sub.add_parser('work', help='log who is working on what, where, and its git state')
    s.add_argument('dir')
    s.add_argument('action', choices=('add', 'update', 'refresh', 'remove', 'show'))
    s.add_argument('--id', help='the work’s id: letters, digits, - and _')
    s.add_argument('--title', help='what it is, in plain words')
    s.add_argument('--status', choices=WORK_STATUS, help='working, waiting (for the reviewer), review (finished, being checked), stuck or done')
    s.add_argument('--kind', choices=WHO_KINDS, help='who: the main session, a side session, a helper subagent, or a person')
    s.add_argument('--name', help='the session’s or agent’s name')
    s.add_argument('--agent', help='the agent type, e.g. general-purpose or reviewer')
    s.add_argument('--model', help='model, e.g. claude-opus-5-5 or "Opus 5.5"')
    s.add_argument('--effort', choices=EFFORTS, help='reasoning effort')
    s.add_argument('--context', type=float, help='how full its context window is, in percent (get_usage)')
    s.add_argument('--tokens', type=int, help='tokens so far (from its task notification)')
    s.add_argument('--minutes', type=float, help='minutes so far')
    s.add_argument('--branch', help='its git branch')
    s.add_argument('--worktree', help='its folder (a git worktree): relative to the repository, or absolute; stored relative')
    s.add_argument('--base', help='the branch it merges into (default: the repository’s default branch)')
    s.add_argument('--pr', help='a pull request number or https:// address, when the GitHub CLI is not there to find it')
    s.add_argument('--round', help='the round it belongs to')
    s.add_argument('--note', help='one line on where it stands')
    s.add_argument('--summary', help='what it delivered, in plain words (the compilation of the work)')
    s.add_argument('--next', help='its next step, in one line')
    s.add_argument('--checks-run', type=int, help='checks or tests run, from a real run')
    s.add_argument('--checks-passed', type=int, help='of those, how many passed')
    s.add_argument('--found', type=int, help='review findings found')
    s.add_argument('--fixed', type=int, help='review findings fixed')
    s.add_argument('--reopened', type=int, help='times it came back after the reviewer approved it')
    s.add_argument('--code', action='append', help='a place in the code, path:line (relative to the repository); repeat for more')
    s.add_argument('--clear-code', action='store_true', help='drop its code links before adding --code ones')
    s.add_argument('--no-github', action='store_true', help='don’t ask GitHub about pull requests')
    s.set_defaults(fn=cmd_work)
    s = sub.add_parser('sync', help='write out/progress.json, the live record the page reads from its db')
    s.add_argument('dir')
    s.set_defaults(fn=cmd_sync)
    a = ap.parse_args(argv)
    a.fn(a)


if __name__ == '__main__':
    main()
