# Writing the cards

`round.json` holds one round:

```json
{
  "id": "r2",
  "title": "Round 2",
  "update": {
    "done": "Filmed three ways a new card can arrive.",
    "needs": "Start with the entrance.",
    "next": "Build the entrance you pick and film it on a phone."
  },
  "cards": [ ... ]
}
```

- `id`: letters, digits, `-` and `_`. Make it new each round (`r1`, `r2`…): the page keys every saved answer by round and card, so a new id starts every card blank.
- `title` names the round in the page header and in the answers comment.
- `subtitle` says in one line what this round is about (config.json's `subtitle` when the round has none). The page shows it under the title when the round has no `update`; with one, the update stands in its place.
- `update` is the round's update, at the top of the page under the round, so the reviewer sees where things stand before any card: three plain sentences, each starting with a capital and short enough to sit on one line of a 360 px phone with its word (about 35 characters, 18 for `needs`: the page puts the number of answers the round asks for before it, "5 answers.", so don't count them in it, a task on Work that waits with no question is named after it, and once an answer is given it says how many are left instead; wide letters such as W and M fill it sooner). The update costs room: its three lines stand where the subtitle's one did, so on a phone the first decision starts two lines (52 px) lower than under a one-line subtitle, and a sentence that wraps costs a line more. The build warns about a sentence too wide for that line, judged by how wide its letters draw, and refuses a sentence over 200 characters or on more than one line. `done` says what this round did, `needs` what needs the reviewer, `next` what comes after. The page shows them as **Done**, **Needs you** and **Next**, each led by the mark it already uses for that (the green check, the amber ring, the arrow); the word says it, never the mark alone. Write them when the round is ready; the build refuses an update missing one of the three, or with anything else in it. It takes the place of the `subtitle`. What I heard from you stays a card of its own (below).

## A card

```json
{
  "id": "enter",
  "kind": "motion",
  "mode": "one",
  "from": "Your note in round 1: “new items just pop in, it feels cheap”",
  "title": "How a new card arrives in the list",
  "line": "Three ways in, each under half a second. The films play at full speed; open one and use ¼× to see the easing.",
  "options": [
    {"id": "slide", "label": "Slides up", "media": "media/enter-slide.mp4"},
    {"id": "fade", "label": "Fades and rises", "media": "media/enter-fade.mp4", "posterAt": 1.2}
  ],
  "pick": "fade",
  "why": "It's the calmest, and your eye stays where the card lands.",
  "reversible": "easy",
  "evidence": {"state": "verified", "how": "Filmed on the phone; films looked at again"},
  "code": ["src/list/CardList.tsx:84-112", {"path": "src/list/motion.ts", "line": 12, "label": "Easing"}],
  "work": "list-films"
}
```

A choice of words is a `text` card: the wordings are the options, shown in the serif Claude's own words use, picked the same way. Where two wordings are versions of each other (at least 40% of their words shared), the words that differ are tinted; of three or more, each is compared with the first, so put the one the others vary first. The reviewer can edit a wording in place (the pencil) instead of describing the change in a note: their version is then the answer (`references/answers.md`).

```json
{
  "id": "empty-words",
  "kind": "text",
  "title": "What the empty list says",
  "line": "The same picture sits above either wording. Pick the one that sounds like the app.",
  "options": [
    {"id": "plain", "label": "Plain", "text": "No notes yet.\nTap + to write your first one."},
    {"id": "warm", "label": "Warmer", "text": "Nothing here yet.\nTap + to write your first note."}
  ],
  "pick": "plain",
  "why": "It's the shorter of the two, and still says what to do.",
  "reversible": "easy",
  "evidence": {"state": "inferred", "how": "Reasoned from the app's other messages; not tried with users"}
}
```

| Field | Needed | What it is |
| --- | --- | --- |
| `id` | yes | Unique in the round. Shown in the answers comment as `[id]`. |
| `kind` | yes | `motion`: every option is a film (MP4). `look`: every option is a still (exactly two of one pixel size can also be compared on a slider, `media.md`). `text`: every option is a wording (A/B copy, before and after). The build refuses a still on a motion card, a film on a look card, and media on a text card. |
| `mode` | no | `one` (default): one pick, a radio group on the page. `many`: any number, a group of checkboxes. `none`: nothing to pick, only a note. `verdict`: finished work to approve or send back (below). Space or Enter picks, and tapping a chosen one again clears it; on a `one` card the arrow keys move between the options (one Tab stop for the group), and a pick folds the card to its one-line row a moment later, so the reviewer moves on. |
| `title` | yes | The decision, named. A question works well ("Ship on Friday, or wait for the fix?"). The page shows it whole wherever it appears (the card, its folded row, What will be sent, an earlier round's rows, full screen), wrapping rather than cutting it short, as it does every label and choice: a long one costs lines, never words. |
| `line` | no | Plain words: what changed, why it matters, what to look at. Two or three sentences. Set like a Claude message: **bold**, *italic*, `code`, `- ` or `1. ` lists, `> ` quotes, line breaks, and https links (bare, or `[words](https://…)`), which open in a new tab (see "Formatting your words" below). Each paragraph reads as Work's summary does: a run-on one (three sentences or more, two past 160 characters, or one sentence of three or more clauses joined by semicolons) shows its first sentence (or clause) as a lead in the ink and each one after it as a row of its own, in the quieter ink; a first sentence all in bold leads too. Steps numbered in the line ("To try it: 1. … 2. …", led by nothing or a colon) show as a numbered list. A paragraph of two short sentences stays one, and a list, a quote, What I heard and a paragraph written in lines keep their layout (`references/progress.md`). |
| `options` | one of these | Films or stills to pick between: `id`, `label`, `media` (a path inside the Supersteward folder, of letters, digits, `-`, `_`, `.` and `/` only), and for films `posterAt` (the second shown before it plays; default 0.25). On a `text` card, `text` instead of `media`: the words themselves, line breaks kept, at most 2000 characters. |
| `choices` | | Text answers (`id`, `label`) instead of picking a picture, for a card with one comparison picture or none. |
| `means` | no | On an option or a choice: what picking it leads to, in one plain line of at most 80 characters ("Two more days; the fix is tried on a phone first"), when its name alone doesn't say. Shown under its name on the row or tile, and heard as its description. Only on what is picked (not on a picture that is only shown beside `choices`), starting with a capital, and part of the card's `sig`, so changing it after an answer opens the card again. Say it for every option of a card or for none, in the same terms (time, what it costs, what is lost), and keep your own view for `why`. Like `action`, never one that merges, pushes or publishes: the build refuses it. |
| `textOnly` | | When the card has nothing to look at, say why ("A schedule question; there's nothing to look at"). The build insists on media or a reason. |
| `pick`, `why` | no | Claude's recommendation (an option or choice id) and one plain sentence of why. Shown in a small quiet box, "✦ Claude suggests Fades and rises", with the sentence under it in Claude's message type (Markdown allowed), right before the rows the reviewer picks from (after any films or pictures); the options themselves carry no mark. Never picked for the reviewer. A pick needs a why. |
| `noPick` | without a `pick` | Why you suggest nothing, in one plain line ("A matter of taste, so it is yours to call"), shown where the suggestion goes. The build refuses a card to pick from that has neither (a verdict card carries neither). Not part of the `sig`. |
| `reversible` | no | `easy` or `hard`: only `hard` is shown, as "Hard to undo" (a lock) on one grey line before the options; `easy` stays valid and says nothing. |
| `evidence` | no | What Claude's pick rests on, beside `reversible` before the options. Give `{"state": …, "how": …}`: **verified** (you ran, measured or filmed it; `how` is required: "Filmed on the phone build", "Measured at 120 Hz on the Simulator"), **inferred** (reasoned from code, docs or data, not run: "From the code in `merge.ts`") or **unverified** (nobody checked it: "Not tested yet"). The page shows each with its own glyph and word, Verified, Inferred or Not verified, then the how, never by colour alone. `how` is one plain phrase of at most 80 characters; inline marks (`code`, **bold**) work. A plain phrase alone (`"evidence": "Not tested yet"`) still builds, as before 0.6, without a state, except `"Verified"` alone: the build refuses it, because Verified always says how. A verified one may add `where`, one plain line of at most 40 characters ("in Chrome only"), shown as "Verified in Chrome only: …"; it isn't part of the `sig`. Write `how` for the reader, never in your own terms: "Checked at phone and laptop sizes, light and dark", not "Whole page suite here and on GitHub". Never a score or a percentage: the build refuses `%` (full-width `％` too), "percent", "per cent", "percentile", "8/10", "9 out of 10", "score", a confidence given as a number and the like. A count of what was done ("Tested on 3 of 4 phones") is fine. |
| `unsure` | no | Exact words on the card you doubt, each with why: at most 3 of `{"words": "two more days", "why": "My estimate from reading the code; nobody has tried the fix yet"}`. The words stand under a dashed amber line where they are; a tap, Enter or Space opens the why under their paragraph, with the words named in it. For a doubt about a figure or a few words; `evidence` is about the whole card, and a doubt that changes the decision belongs in the `line` itself. `words` are copied from the `line`, or from a wording on a `text` card, and must be there exactly once (take in a word more when they aren't): inside one sentence without the mark that ends it, with no Markdown marks in them (they may stand inside **bold** or `code`), not in a link, not overlapping another's. Words and why are each one line of at most 120 characters, and the why starts with a capital. The build refuses the rest, saying which. Part of the card's `sig`, so changing one after an answer opens the card again. |
| `action` | no | What you do once the card is answered: on a verdict card, once it is approved ("Deploy to the test server", "Turn the new list on for everyone"). One plain line of at most 80 characters, not on a `mode: "none"` card. Shown before the options as "Once approved: …" or "Once you answer: …", and part of the card's `sig`, so changing it after an answer opens the card again. Once the answer that sets it going was sent, the card's row says **Recorded, not run** until you record the run: `references/answers.md`, Recording what ran. Give it when an answer sets something going that the reviewer would want to see happen apart from their decision. Never one that merges, pushes or publishes: an answer on the page never sets those going, only the reviewer's own words in chat (`references/answers.md`), so ask for them there. The build refuses a card whose action would do one, naming the card: take `action` off, or name a step an answer can set going. One that only names it ("Deploy the merged build to the test server", "Fix merge conflicts", "Turn on push notifications") builds, with a warning; when in doubt it refuses; words anywhere else on the card are not judged. |
| `code` | no | Where it lives in the code: `"path"`, `"path:42"`, `"path:40-58"` (also `path#L40-L58`), or `{"path", "line", "end", "label", "ref"}`. Paths are relative to the repository. Each becomes a link that opens the file at its lines on GitHub, GitLab or Bitbucket in a new tab; a branch that isn't pushed yet shows the path marked "only on this computer". The links sit behind the card's **Details**, closed until the reviewer opens it; a screen reader hears "Details for <the card's title>", with "(2 of 2)" after it when two cards share a title. |
| `work` | no | The id of the piece of work in `work.json` the card belongs to: its code links open at that work's branch, the card names the piece and where it stands ("Unblocks <title> · Needs you"), can show it in place and takes the reviewer to its row, and the row names the card and takes them back (`references/progress.md`). `ref` (a branch or commit) overrides it; without either, links open at the repository's branch (`config.json` `repo.branch`, else its default branch). |
| `from` | no | Where the card came from, quoting the reviewer when it was their note. Shown under the title with a note icon and led by "You said:", unless it names itself ("Your note in round 3:"). The page never changes or formats the words; you may put a slip of the keyboard right ("dont hyou" is "don't you"), never a word, and not when you aren't sure what was meant. A long quote shows its first words and "…", and a tap shows the rest. |
| `live` | no | Where they can try it themselves ("In today's preview build"). |

`items` is read as `cards`, `mine` as `pick` and `mineWhy` as `why`, so older round files still build; an `area` is ignored.

## How to write them

- **One decision per card.** Two questions make two cards. A card that only informs is `mode: "none"`; use it rarely, and for something the reviewer may correct (a "What I heard from you" summary works).
- **What I heard from you** is a `mode: "none"` card whose `line` holds a list with a tag on every item saying what became of each note: `[done]` (done in this round), `[kept]` (left as it was), `[later]` (queued for a later round), `[answer]` (a question of theirs answered) or `[ask]` (a question back to them). Give every question a card of its own in the same round and write `[ask:<card id>]`: its line ends with **Answer it**, and once that card is answered it counts as answered. The build refuses an id that isn't a card of the round and warns on a plain `[ask]`. Put the card first in the round, so the reviewer sees what became of their last notes before anything is asked. Start each item with its topic in bold: `- [done] **The rail.** Back to the plain list, wider.` The page shows a count for each kind (chips, or, from six notes of more than one kind, switches that show only that kind), then a row per note: a mark that says what became of it (green for done, amber for a question to them, grey for the rest; a screen reader hears the word), the topic in bold and the words under it. A row has no button: the reviewer corrects what Claude heard in the card's note, which waits behind **Something wrong? Add a note**, so don't ask for it in the line. Once every decision in the round was sent, the card folds to one line with its counts ("4 done, 1 kept"). The build refuses a tag it doesn't know, a list where some items have none, an item without its topic in bold, and a numbered list with tags. The tags are in the line, so the fingerprint and the answer's copy of the card keep them.
- **Decided without asking** is a standard `mode: "none"` card with the id `decided`, for what you settled yourself in this round that this reviewer would care about: a name, a look, a trade-off, something left out. One card lists at most five, each one line: what, then why (`- Kept the old file name, so links still work`). Nothing to report, no card. It never holds what needed their yes (merging, spending, deleting): ask for that as a decision. It counts as no open decision; its note asks *Something to change?* and is how they correct you.
- **Show, don't describe.** Motion is judged on film at real speed; looks on stills at the size they'll be seen. Options in one card share size, crop and content, so only the thing being decided differs.
- **Before | after** in one film or still makes a change obvious; `supersteward.py compare before.mov after.mov --out media/x.mp4` builds one.
- **Light and Dark** both, where the work has both: as two options, or a still per theme.
- **Always give your pick and why** when there's a pick to make. The reviewer may disagree; they shouldn't have to guess what you think. With nothing to suggest, say why in `noPick`; a list of ideas still has one you'd do first.
- **Say how it can be undone and what it rests on** when that matters: `reversible` and `evidence`, true to what you did. Verified only for what you ran, measured or filmed, and say how; inferred when you reasoned it; unverified when nobody checked. A mock-up is never verified as the real thing: "Mock-up films; not filmed on a phone yet".
- **Every card with something to pick also offers None of these and Decide later.** You don't add them. They come after the options and before the note, your pick above the options, so the reviewer reads your view before turning every option down: two more rows like the options, each glyph where a letter goes, what each does said on hover and to a screen reader. Keep options honest, so None of these stays rare and means something.
- **Sentence case, and no letters of your own.** Titles, labels, choices, code link labels, the round's title, and each paragraph and list item of a card's `line` start with a capital and keep the rest lowercase, as Claude's own interface does ("Fades and rises", not "fades and rises" or "Fades And Rises"). Names keep their own spelling (iPhone, macOS, GitHub, npm), and text that starts with a digit or a symbol is left alone. The page puts a letter key (A, B, C…, then AA after Z) in a column beside each option, so never start a label with one ("A: Slides up", "B. Warmer", "(C) Later"). `supersteward.py build` refuses a lowercase start or a letter prefix on a title, label, choice or link, and a lowercase start to a line's paragraph or list item (past bold or italics; a start in `code`, a quote, a version, a link or an abbreviation such as e.g. is left alone), and warns on Title Case; on `work.json` titles it only warns. `answered` and `sync` never check it, so a label's case never stops an answer being saved.
- **Plain words.** Name things as the reviewer does. No internal names, ticket numbers or file paths in titles: paths go in `code`, where they're links. No eyebrow labels, step counters or lines that repeat the title: the page says where each card stands ("2 of 5") and, on a `many` card, how many are picked.
- **Asked again?** Give a decision the same `id` when you bring it back in a later round: the record (`decisions` in `progress/now`) counts decisions asked again by their id, and the card shows under its title what the reviewer said each time before (the round, the outcome, their version of a wording and their note). A card that only informs (`mode: "none"`, such as What I heard from you, which keeps its id every round) asks nothing, so it never shows this, and its notes never show on a later card under its id; they stay in their saved round.
- **A new version is a new file.** Save what you changed under a new file name (`media/list-2.png`, not `list-1.png` again) and keep the old one in the folder. When a card is asked again under the same `id` after Needs changes, or after any pick with a note or a drawing on it, the page puts a small switch under its picture, **Now** and **Round 3, sent back** (**Round 3, your pick** for a picked option; **Round 3, as you saw it** where the answer was one of the card's own choices or Approve), which shows the earlier one in the same place; in full screen it is a step after the new one, with nothing to pick, and the slider lays the two over each other when they have one size. Marks they drew and sent with that answer lie on it where they were drawn, there and in full screen, to look at only: they belong to that answer and go nowhere again. An answer sent again replaces the one before whole, marks included: sent again with only its note changed and nothing newly drawn, it has no marks, and none come back. It needs the very file the reviewer judged: the answer keeps its hash, and a file written over, changed or gone shows nothing rather than a picture they never saw. Only the newest answer counts, so a card approved since with neither shows no switch, and of several options only the picked one has it. Looking picks and sends nothing, an answer given meanwhile is to the new one and brings it back, and the switch is no part of the card's `sig`.
- **Keep the round short.** Ten cards or fewer is easy to answer in one sitting; the build warns past twenty. Order cards by how much the answer changes what you do next, and ask what would change a thing before you ask whether the thing is right: the sound of a film before the film. Say a fact once; where two cards must both say it, they say the same.
- **A fresh look at every film before it says Verified.** You know what the film is meant to show, so you see it there. Before a film on a card says Verified, someone who didn't make it (a subagent or a new session, never you in this one) looks at its frames alone: the card's frame sheet, made by `supersteward.py sheets supersteward` after the films' last change, or the film itself (`references/media.md`), and nothing else, not the card's line, your pick or why, your notes or what you meant it to show. They say what moves, in what order, and anything that jumps, flashes, sits off its place or is cut off. Compare that with what the card says; where they differ, fix the film or the words and look again. Say so in `how` in the reader's words ("Filmed on the phone; films looked at again"). With no way to run that look, the film stays unverified ("Filmed on the phone; films not looked at again yet") and you say in chat that it's waiting for one.
- **Never fake it.** A film is of the real build; a mock-up says it's a mock-up in its label and in its evidence. Don't round numbers into claims ("60 fps") you didn't measure.
- **Changing a card after it was answered.** `supersteward.py build` gives every card a `sig`, a short fingerprint of the decision it asks: the question (`title` and `line`, exactly as written: only spacing and line breaks don't count, so `Remove *.log?` and `Remove .log?` are two questions), `mode`, each option by its id, label and content (a film or still by a hash of the file itself, a wording by its words), each choice by its id and label, your pick, the evidence (its state and how), `reversible`, `action`, each `means` and each `unsure` (when given). Not the why, the code links, `from`, `live` or the order of the options. When any of those changes after the reviewer answered, the card opens again on their page and says **Changed since you answered**, with what changed ("Option C added", "Claude's pick changed from B to C", "The question changed"), until they keep or change their answer. So a new film saved under the old file name counts as a change, and the same film under a new name doesn't. Rewording the why doesn't count; making the line bold does. Answers saved before 0.6 have no fingerprint and never say it. On the page each film or still also carries the first 12 characters of its content's hash (`hash`).

## Your pick is a view, never a default

The page never picks for the reviewer: your pick shows as "Claude suggests B", and nothing is chosen until they tap it. There is no one-tap "accept all", "approve all" or "use Claude's picks", and you never add one (a choice labelled "Go with your picks" is the same thing). A pick made for someone gets approved without being looked at, and a round of approvals nobody looked at tells you nothing: that's approval fatigue. Every answer you get back is one they chose.

## A verdict card

Most of a round can be finished work waiting for a yes. Ask for it with `mode: "verdict"`: the page gives two choices, **Approve** and **Needs changes**, one tap each, and **Decide later**. Show the work as one picture or film (`options`) or say why there's nothing to look at (`textOnly`), and say what was done and checked in `line` and `evidence`.

```json
{"id": "list-done", "kind": "look", "mode": "verdict", "title": "The new list is ready",
 "line": "Rebuilt on the new store; scrolling and search work as before.", "textOnly": "Try it in today's preview build",
 "evidence": {"state": "verified", "how": "Tried on the phone build"}, "work": "list-store"}
```

- No `choices` and no `pick`: the build refuses both. A suggestion to approve your own work is the approval nobody looks at (above).
- No **None of these** and no **Use my note as the answer**: the two answers cover every outcome. Tapping **Needs changes** takes the reviewer to the note, which asks *What needs to change?*. The note isn't required.
- When approving sets something going (a deploy, a switch turned on), say so in `action`: the page shows it before they answer, and keeps their approval apart from whether it ran.
- It is built as a one-pick card with the choices `approve` and `changes`, so its answer is sent, saved, fingerprinted and read as any other: `Picked: “Approve”` or `Picked: “Needs changes”` (`references/answers.md`).

## Choices or options?

- Several films or stills, each a candidate: `options`, and the reviewer picks tiles.
- Several wordings: a `text` card, each wording an option.
- One picture comparing everything (a side-by-side), or a yes/no on something shown: one option plus `choices`. A card's only picture is shown across the whole row.
- Nothing to look at: `textOnly` plus `choices` (or `mode: "none"` for a note).
- Finished work to approve or send back: `mode: "verdict"`.

## Formatting your words

What you write on a card (`line`, `why`, `evidence`, `live`) and on a piece of work (`summary`, `note`, `next`) is set like a Claude message. Everything is escaped first; then only these become formatting: `**bold**`, `*italic*` or `_italic_`, `` `code` ``, lists (lines starting `- ` or `1. `), quotes (lines starting `> `), line breaks, and https links, bare or as `[words](https://…)`, which open in a new tab. Any other link (http, javascript, data) and any HTML stay as text. Emphasis opens and closes only at the edges of words, so `src/*.ts` and `snake_case` stay as written; a bare link leaves out the punctuation, quote or bracket that follows it, and keeps brackets it opens itself (`…/Foo_(bar)`). A hyphen at the start of a figure shows as a true minus (−40%), bold, in italics, quoted or in a link's words too; one inside a name, glob, range or date (`app_-1.txt`, `3-4`) stays, and so does one in `code`: put a command's flag there (`git log -3`). A line longer than 2,000 characters keeps only `code` and bare links. Use it to make the one thing that matters stand out, a list where there really are steps, and `code` for names in the code; most lines need none of it. The reviewer's notes, and their words that `from` quotes, are never formatted: they show exactly as typed. A `text` card's wordings are never formatted either: they're the words being compared.
