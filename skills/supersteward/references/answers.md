# Reading the answers

## How they arrive

The reviewer's answers save to the artifact's db as they go, one document per card in the collection `answers` (id `<round>--<card>`). Each save first reads the card's saved document and joins it with what this page changed, field by field, so answers given in two tabs or on two devices don't overwrite each other (a note both changed keeps both sets of words, a line both have once; picks on a "many" card join; on a "one" card the answer changed last wins). Two saves at the very same moment can both read before either writes, and the db keeps only the later: each record says which tab saved it and how many saves of each tab it holds, so the tab whose save was replaced finds out when it next reads the card (two seconds after each save, when the reviewer comes back to it, and before Send) and saves both joined. Only a tab closed within those two seconds can lose the change it saved last. Leaving the page right after typing writes what's waiting at once, without reading first. Answers saved elsewhere also join in when the reviewer comes back to the page and before each Send, even when that read is slow. When they tap **Send to Claude**, the page posts one comment with every answer that's new since their last send, and the Claude desktop app forwards it to the session that's watching the page. Long answers don't fit one comment (4 KiB): the first part goes to Claude and says how many follow, and the rest are replies in the same thread. A card counts as sent only once every piece of its answer is posted, and anything typed while it was sending waits for the next Send. If a part fails to post, the next Send carries on in the same thread from that part, as long as nothing in it has changed; otherwise it sends everything new again in a fresh thread.

The comment looks like this:

```
Answers from Supersteward, Round 2 [r2]:

• How a new card arrives in the list [enter]
  Picked: “B: fades and rises”
  Also: “Could it land a little softer?”
    in your words: “um could it like land a bit softer maybe”

• Header colour: which could work? [header]
  Picked: “Blue”, “Green”
  On “Green”: “the dark one looks too grey”
    dictated: “the dark one looks to grey”

• List spacing [spacing]
  None of these
  Also: “Both feel cramped on the small phone”

• Ship on Friday, or wait for the sync fix? [ship]
  Decide later
```

Pages published before the plugin was renamed begin their message with "Answers from Heimdall"; read those exactly the same way.

- A line in quotes is the note as the reviewer left it; it may be a rewrite they accepted from **Improve**.
- `in your words:` is what they wrote or said before improving it. Where the two differ in meaning, their words win; ask if unsure.
- `dictated:` is a phrase as the transcription heard it, sent when the note no longer contains it (they corrected it). Trust the correction, but read the transcript for anything the note dropped.
- `At 1.25 s of 4.20 s:` at the start of a note means they paused that film there: step to that frame before judging.
- `None of these` means no option fits (Claude's pick included). Read the note for what would; if there's none, ask in your reply.
- `Decide later` means they're putting it off: don't act on it, don't wait on it, and bring it back in a later round only if it still matters. On its own it isn't counted as an answer to send; it goes along with the next answers they send, and waits in the db until then.
- `Cleared: no pick and no note now.` means they took back an earlier answer.

## Where each answer stands, on the page

An answered card folds to one row that says where its answer stands:

- **Answered**: saved on the page, not sent yet.
- **Sent 08:14**: it went to you in a Send, at that local time (with the day, when it wasn't today).
- **Settled**: you replied to that send or resolved its thread. The page shows this only from a record you write, never from silence, and only for the send you read: an answer the reviewer changed or sent again after that is Answered or Sent again until you settle it too. A card left for later is never settled (it went along with the send; you don't act on it), so it stays Sent.
- An answer another tab changed while a Send was on its way, after that Send read the answers, is Answered again: the Send didn't carry the change.

The page can't read comment threads (the `comments` capability only writes), so the record is a field of the live progress record: `supersteward.py answered … --status replied` (or `resolved`) notes, for each card in the db file you give it, the time of the send it holds (`sentAt`), and `supersteward.py sync` puts that in `progress/now` as `settled: {"<card id>": <send time in ms>}`. Write it to the db and the page shows Settled at once.

## What to do, in order

0. **Log the weekly limit now**, as the answers arrive, before any work on them: `supersteward.py cost supersteward answered --usage <weekly %>`. Logged later, the round's figure would take in that work too.
1. **Read the whole thread**: `read_comments` with the slug, then with the thread id. If part 1 says more parts follow and they aren't there yet, read again a few seconds later.
2. **Read the records**: `db_query` on collection `answers` with `where` round `==` this round's id. They hold everything, including what was never sent: picks, `verdict` (`"none"` for None of these, `"later"` for Decide later; absent otherwise), `rev` (how many times the record was saved; the page uses it to never take an older copy for a newer one), `by` and `writes` (the tab that saved it, and how many saves of each tab it holds: how a tab finds a save of its own that another replaced), notes, `rawNote` / `rawNotes` (words before Improve) and `spokenNote` / `spokenNotes` (each dictated phrase as transcribed). Save the result to a file.
3. **Save the round**: `supersteward.py answered supersteward --db <that file> --thread <thread id>` prints a digest of every answer with the reviewer's own words (`none of these` and `decide later` on their own lines), writes `rounds/<round>-answered.json` (with `verdict` beside the picks) and stamps the answer time (the first time only). Each thread's status starts as `open`: saved, not replied to yet (a status from an earlier thread, or the `replied` that 0.3 wrote by default, never carries over; one you gave with `--status` for the same thread does). It counts cards left for later apart from those answered. It refuses a file with no answer records in it, and keeps earlier saved answers for cards the file doesn't include. Add `--summary <file>` with `{"<card id>": "what they decided, in a few words"}` to keep your reading of each answer beside the record (run it again; it rewrites the file).
4. **Reply in the thread** (`reply_comment`): one short line per card, saying what you'll do with each answer; answer their questions there. Plain text, few marks. Never put another person's data, or things they didn't ask about, in a reply. Then mark it on the page: `supersteward.py answered supersteward --db <the same file> --thread <thread id> --status replied`, `supersteward.py sync supersteward`, and write `out/progress.json` to `progress/now` (`references/progress.md`). Those answers now say Settled (not cards left for later). Use the file you read for this thread, never a newer one: a send you haven't read must not look settled.
5. **Act.** A pick becomes the plan. A note is a task: do it, or answer it. A card with no answer is undecided: ask again next round only if it still matters. Disagreement with your pick is information, not a debate to reopen.
6. **Update Work** (`supersteward.py work … update`: status, note, summary, and checks and findings from real runs; then sync: `references/progress.md`).
7. **Leave the thread open** after you reply: claude.ai hides resolved threads (they only show under "Show resolved" in the comments panel), so a reply in a resolved thread is one the reviewer won't find. Resolve it (`resolve_comment`) once the reviewer has seen your reply, for example when their next send arrives, or when they ask you to; then run `answered` once more with the same file and `--status resolved` (and sync) so the round's file says so. Say in the reply that it stays open until then only if they might wonder.

Answers can arrive in pieces: the reviewer may send twice. Each send is its own thread; the db always has the latest of everything.
