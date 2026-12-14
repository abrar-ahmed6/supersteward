# Writing the cards

`round.json` holds one round:

```json
{
  "id": "r2",
  "title": "Round 2",
  "subtitle": "How new cards arrive, and when to ship.",
  "cards": [ ... ]
}
```

- `id`: letters, digits, `-` and `_`. Make it new each round (`r1`, `r2`…): the page keys every saved answer by round and card, so a new id starts every card blank.
- `title` names the round in the page header and in the answers comment. `subtitle` says in one line what this round is about.

## A card

```json
{
  "id": "enter",
  "kind": "motion",
  "mode": "one",
  "from": "Your note in round 1: “new items just pop in, it feels cheap”",
  "title": "How a new card arrives in the list",
  "line": "Three ways in, each under half a second. The films run at real speed; open one and use ¼× to see the easing.",
  "options": [
    {"id": "slide", "label": "A: slides up", "media": "media/enter-slide.mp4"},
    {"id": "fade", "label": "B: fades and rises", "media": "media/enter-fade.mp4", "posterAt": 1.2}
  ],
  "pick": "fade",
  "why": "It's the calmest, and your eye stays where the card lands.",
  "reversible": "easy",
  "evidence": "Filmed on the real build",
  "code": ["src/list/CardList.tsx:84-112", {"path": "src/list/motion.ts", "line": 12, "label": "easing"}],
  "work": "list-films"
}
```

A choice of words is a `text` card: the wordings are the options, shown in the serif Claude's own words use, picked the same way.

```json
{
  "id": "empty-words",
  "kind": "text",
  "title": "What the empty list says",
  "line": "The same picture sits above either wording. Pick the one that sounds like the app.",
  "options": [
    {"id": "plain", "label": "A: plain", "text": "No notes yet.\nTap + to write your first one."},
    {"id": "warm", "label": "B: warmer", "text": "Nothing here yet.\nYour first note is one tap away."}
  ],
  "pick": "plain",
  "why": "It says what to do in the fewest words.",
  "reversible": "easy",
  "evidence": "Not tested with anyone yet"
}
```

| Field | Needed | What it is |
| --- | --- | --- |
| `id` | yes | Unique in the round. Shown in the answers comment as `[id]`. |
| `kind` | yes | `motion`: every option is a film (MP4). `look`: every option is a still. `text`: every option is a wording (A/B copy, before and after). The build refuses a still on a motion card, a film on a look card, and media on a text card. |
| `mode` | no | `one` (default): one pick, a radio group on the page. `many`: any number, a group of checkboxes. `none`: nothing to pick, only a note. Space or Enter picks, and tapping a chosen one again clears it; on a `one` card the arrow keys move between the options (one Tab stop for the group). |
| `title` | yes | The decision, named. A question works well ("Ship on Friday, or wait for the fix?"). |
| `line` | no | Plain words: what changed, why it matters, what to look at. Two or three sentences. Set like a Claude message: **bold**, *italic*, `code`, `- ` or `1. ` lists, `> ` quotes, line breaks, and https links (bare, or `[words](https://…)`), which open in a new tab (see "Formatting your words" below). |
| `options` | one of these | Films or stills to pick between: `id`, `label`, `media` (a path inside the Supersteward folder, of letters, digits, `-`, `_`, `.` and `/` only), and for films `posterAt` (the second shown before it plays; default 0.25). On a `text` card, `text` instead of `media`: the words themselves, line breaks kept, at most 2000 characters. |
| `choices` | | Text answers (`id`, `label`) instead of picking a picture, for a card with one comparison picture or none. |
| `textOnly` | | When the card has nothing to look at, say why ("A schedule question; there's nothing to look at"). The build insists on media or a reason. |
| `pick`, `why` | no | Claude's recommendation (an option or choice id) and one plain sentence of why. Shown in a quiet box, "✦ Claude suggests B: fades and rises", with the sentence under it in Claude's message type (Markdown allowed) and `reversible` and `evidence` under that; the option itself carries Claude's mark ✦ after its label ("Claude suggests this" to a screen reader). Never picked for the reviewer. A pick needs a why. |
| `reversible` | no | `easy` or `hard`: shown as "Easy to change later" (an undo arrow) or "Hard to undo" (a lock), in Claude's box under its why (on a line of its own when there's no pick). Give it when it changes how carefully the reviewer should decide. |
| `evidence` | no | What Claude's pick rests on, in one plain phrase of at most 80 characters: "Filmed on the real build", "Not tested yet", "Seen on two test phones". Shown beside `reversible`, with a flask; inline marks (`code`, **bold**) work. Never a score or a percentage: the build refuses `%` (full-width `％` too), "percent", "per cent", "percentile", "8/10", "9 out of 10", "score", a confidence given as a number and the like. A count of what was done ("Tested on 3 of 4 phones") is fine. |
| `code` | no | Where it lives in the code: `"path"`, `"path:42"`, `"path:40-58"` (also `path#L40-L58`), or `{"path", "line", "end", "label", "ref"}`. Paths are relative to the repository. Each becomes a link that opens the file at its lines on GitHub, GitLab or Bitbucket in a new tab; a branch that isn't pushed yet shows the path marked "only on this computer". The links sit behind the card's **Details**, closed until the reviewer opens it. |
| `work` | no | The id of the piece of work in `work.json` the card belongs to: its code links open at that work's branch. `ref` (a branch or commit) overrides it; without either, links open at the repository's branch (`config.json` `repo.branch`, else its default branch). |
| `from` | no | Where the card came from, quoting the reviewer when it was their note. Shown under the title with a note icon, exactly as written: it's their words, so it's never formatted. |
| `live` | no | Where they can try it themselves ("In today's preview build"). |

`items` is read as `cards`, `mine` as `pick` and `mineWhy` as `why`, so older round files still build; an `area` is ignored.

## How to write them

- **One decision per card.** Two questions make two cards. A card that only informs is `mode: "none"`; use it rarely, and for something the reviewer may correct (a "What I heard from you" summary works).
- **Show, don't describe.** Motion is judged on film at real speed; looks on stills at the size they'll be seen. Options in one card share size, crop and content, so only the thing being decided differs.
- **Before | after** in one film or still makes a change obvious; `supersteward.py compare before.mov after.mov --out media/x.mp4` builds one.
- **Light and Dark** both, where the work has both: as two options, or a still per theme.
- **Always give your pick and why** when there's a pick to make. The reviewer may disagree; they shouldn't have to guess what you think.
- **Say how it can be undone and what it rests on** when that matters: `reversible` and `evidence` in plain words, true to what you did. "Filmed on the real build" only when you filmed it; "Not tested yet" when you didn't.
- **Every card with something to pick also offers None of these and Decide later.** You don't add them. They sit under your pick, beside the note, so the reviewer reads your view before turning every option down. Keep options honest, so None of these stays rare and means something.
- **Plain words.** Name things as the reviewer does. No internal names, ticket numbers or file paths in titles: paths go in `code`, where they're links. No eyebrow labels, step counters or lines that repeat the title.
- **Asked again?** Give a decision the same `id` when you bring it back in a later round: Insights counts decisions asked again by their id.
- **Keep the round short.** Ten cards or fewer is easy to answer in one sitting; the build warns past twenty. Order cards by how much the answer changes what you do next.
- **Never fake it.** A film is of the real build; a mock-up says it's a mock-up in its label. Don't round numbers into claims ("60 fps") you didn't measure.

## Your pick is a view, never a default

The page never picks for the reviewer: your pick shows as "Claude suggests B", and nothing is chosen until they tap it. There is no one-tap "accept all", "approve all" or "use Claude's picks", and you never add one (a choice labelled "Go with your picks" is the same thing). A pick made for someone gets approved without being looked at, and a round of approvals nobody looked at tells you nothing: that's approval fatigue. Every answer you get back is one they chose.

## Choices or options?

- Several films or stills, each a candidate: `options`, and the reviewer picks tiles.
- Several wordings: a `text` card, each wording an option.
- One picture comparing everything (a side-by-side), or a yes/no on something shown: one option plus `choices`. A card's only picture is shown across the whole row.
- Nothing to look at: `textOnly` plus `choices` (or `mode: "none"` for a note).

## Formatting your words

What you write on a card (`line`, `why`, `evidence`, `live`) and on a piece of work (`summary`, `note`, `next`) is set like a Claude message. Everything is escaped first; then only these become formatting: `**bold**`, `*italic*` or `_italic_`, `` `code` ``, lists (lines starting `- ` or `1. `), quotes (lines starting `> `), line breaks, and https links, bare or as `[words](https://…)`, which open in a new tab. Any other link (http, javascript, data) and any HTML stay as text. Emphasis opens and closes only at the edges of words, so `src/*.ts` and `snake_case` stay as written; a bare link leaves out the punctuation, quote or bracket that follows it, and keeps brackets it opens itself (`…/Foo_(bar)`). A line longer than 2,000 characters keeps only `code` and bare links. Use it to make the one thing that matters stand out, a list where there really are steps, and `code` for names in the code; most lines need none of it. The reviewer's notes, and their words that `from` quotes, are never formatted: they show exactly as typed. A `text` card's wordings are never formatted either: they're the words being compared.
