<img src=".claude-plugin/icon.png" width="80" alt="">

# Supersteward

**Claude asks. You tap.** A steward runs a house for its owner: keeps the work going, keeps the books, and brings the owner only the decisions that are theirs to make. Supersteward does that for you and Claude. Claude brings you decisions to make, shows you what it and its agents are working on, and tells you what it's costing, all on one page that works on your phone and looks at home in Claude.

**Who it's for:** anyone who builds by handing work to agents and still wants the last word. Vibe coders and founders who don't read diffs. Product managers and owners who decide what ships. Design engineers who judge by looking. Engineers running several agents at once.

You don't run any commands: Claude does the setup and keeps the page up to date. You look, tap and talk.

[Install](#install) · [The guide](docs/guide.md) · [What changed](CHANGELOG.md) · [Latest release](https://github.com/abrar-ahmed6/supersteward/releases/latest)

<table align="center">
  <tr>
    <td><img src="docs/round.webp" width="280" alt="A film of one round on a phone: two decisions picked, Send to Claude, then Work, what the round took and cost, and an earlier round opened to see what it did"></td>
  </tr>
</table>

<p align="center"><sub>One round on the example page that comes with the plugin: pick, pick, send, then see the work and its cost. Its app, names and figures are made up.</sub></p>

## Why

Agents work fast and ask a lot. The questions get buried in the chat, "done" is hard to check, and nobody can say what it cost. Supersteward puts all three on one page:

- **Decisions you can see.** One card each, with a film for anything that moves and a picture for anything about looks, in full screen when you want to look closer. Claude says which it would pick and why, and never picks for you.
- **Answers that arrive.** Tap, type or speak a note, and send everything at once. What you leave for later stays out of your way. Claude acts only on what you sent, never on drafts.
- **Notes that come back.** The next round starts with what Claude heard from you and what became of each note: done, kept, later or answered.
- **Work you can check.** What needs you stands first, with its question and what it has cost so far. Then what was done, what the checks really found and what they didn't cover. Work with nothing checked says **Not checked**.
- **Cost you can follow.** What each round took in time, tokens and list price, task by task, and how it moved since the round before.
- **Decisions you can look back on.** A decision that comes back shows what you answered the last time.

<table>
  <tr>
    <th>Review</th>
    <th>Work</th>
    <th>Each round, with its tasks and cost</th>
  </tr>
  <tr>
    <td><img src="docs/review-light.png" width="250" alt="Review on a phone, in Light: a decision, 3 of 6, with a short film of each option"></td>
    <td><img src="docs/work-dark.png" width="250" alt="Work on a phone, in Dark: a stuck task with the decision it waits on, what it cost, what was done, its checks and where it stands"></td>
    <td><img src="docs/rounds-light.png" width="250" alt="A round on Work on a phone, in Light: its time to prepare, list price and tokens, then what it did, each task with its price"></td>
  </tr>
  <tr>
    <td>What only you can decide.</td>
    <td>What is being done, and its proof.</td>
    <td>What each round did, and what it took.</td>
  </tr>
</table>

The same page on a laptop, light or dark as your device is:

<table>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/laptop-review-dark.png"><img src="docs/laptop-review-light.png" alt="Review on a laptop: which header colours could work, what was answered in the two rounds before, Claude's suggestion with its why, and a picture of each colour"></picture></td>
  </tr>
  <tr>
    <td>A decision: what you said the last times, what Claude suggests and why, and a picture of each option.</td>
  </tr>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/laptop-round-dark.png"><img src="docs/laptop-round-light.png" alt="A round on a laptop: its time to prepare, tokens and cost beside the rounds before, then each task with its state, its share of the round and its price"></picture></td>
  </tr>
  <tr>
    <td>A round: what it took beside the ones before, then each task with its share and its price.</td>
  </tr>
</table>

## Install

At the Claude Code prompt:

```
/plugin marketplace add abrar-ahmed6/supersteward
```

```
/plugin install supersteward@supersteward
```

Or in a terminal:

```bash
claude plugin marketplace add abrar-ahmed6/supersteward
```

```bash
claude plugin install supersteward@supersteward
```

In the Claude desktop app: **+** next to the prompt box, then **Plugins**, **Add marketplace** (`abrar-ahmed6/supersteward`), then **Add plugin**. It then works in every Claude Code session, the desktop app's Code tab included.

To try it for one session without installing, clone this repository and start Claude Code with it:

```bash
claude --plugin-dir /path/to/supersteward
```

Then just ask Claude: *"Set up Supersteward for this project"*, or *"Put the options on my Supersteward page"*.

### Keep it up to date

Claude Code doesn't update plugins from other marketplaces by itself unless you turn that on: type `/plugin`, open **Marketplaces**, choose **supersteward**, then **Enable auto-update**. Or update by hand:

```bash
claude plugin marketplace update supersteward
```

```bash
claude plugin update supersteward@supersteward
```

### A pane beside the chat (optional)

**Supersteward pane** is a second, optional plugin: a read-only glance at your page beside the chat in Claude Code, with your decisions (sent, accepted in chat, Claude replied, left for later), the work, the round's time and cost, and a link that opens the page. It only shows: answers still go through the page. Installing it changes your Claude Code settings, so it's yours to choose: `/plugin install supersteward-pane@supersteward`. Step by step, and what it can reach: [plugins/supersteward-pane/README.md](plugins/supersteward-pane/README.md).

## How a round works

1. **Claude makes the cards**: one decision each, with its pick, why, and links to the code.
2. **You answer when it suits you**, on your phone or computer, and tap **Send to Claude**.
3. **Claude does the work** and keeps Work true while it goes: who, where, what was checked, what it cost.
4. **Claude replies on the page**, and starts the next round when it needs you again.

Merging, pushing, publishing and secrets never come from the page: only from your own words in chat.

## What it needs

You need:
- **Claude Code** with this plugin, and a **Claude account** whose pages (artifacts) can save data, take comments, take dictation and ask Claude. Those are the `db`, `comments`, `dictation` and `sample` page capabilities.
- **The Claude desktop app**, so that **Send to Claude** reaches your working session. Without it, your answers stay saved on the page, and Claude uses them only when you tell it in chat to use your saved answers.

On the computer Claude works on (Claude checks with `supersteward.py doctor`, and offers to install what's missing):
- Python 3.9 or newer and ffmpeg, for films and pictures;
- git, for where the work stands and what it changed;
- optionally, the GitHub CLI signed in, to show pull requests;
- optionally, Node 18+ and Playwright, so Claude can test the page before sending it.

## Good to know

- **Private until you share it.** Anyone you share the page with can see your answers and Work, the repository's name included.
- **As fresh as Claude's last update.** Git states are read when Claude refreshes them, not continuously.
- **Voice notes** work in Chrome-type browsers and the Claude desktop app's main window.
- Every limit and known issue is in [the guide](docs/guide.md#limits).

## More

- [The guide](docs/guide.md): everything the page does, its design rules, limits, and how to try it without a project.
- [What changed](CHANGELOG.md), version by version.
- [AGENTS.md](AGENTS.md): working on Supersteward itself.

## Licence

MIT: see [LICENSE](LICENSE). Supersteward is an independent project. It isn't made or endorsed by Anthropic, and Claude is Anthropic's trademark. The Claude and Codex marks belong to Anthropic and OpenAI, and stand on the page only to say whose agent did the work.

## Credits

The page's icons are from [Phosphor](https://phosphoricons.com) (MIT licence, below). The status glyphs are Supersteward's own. The drawing of Claude's mark comes from [Simple Icons](https://simpleicons.org) (CC0) and of Codex's from [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT, Copyright (c) 2023 LobeHub, on the same terms). The pattern of an agent's mark on Work is ported from [Affect UI](https://affectui.com)'s avatar (MIT, Copyright (c) 2026 Florian Höller (adfects), on the same terms).

> MIT License. Copyright (c) 2023 Phosphor Icons. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
