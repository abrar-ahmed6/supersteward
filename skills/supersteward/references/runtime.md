# What the real claude.ai runtime does

Everything below was seen with earlier versions of the page. Later versions have been published on claude.ai too, but what is listed under **Not yet seen live** hasn't been checked there. The first test, on 12 Dec 2026 (runtime contract 0.2.110), used the example as the page was then, before 0.4, published as a private artifact and then shared publicly by its owner.

## Works as the page expects
- Picks and notes save to `answers` as they're made and come back after a reload.
- `where('round', '==', id)` filters the answers query; the page's fallback (read all) never ran.
- `supersteward.py sync` then `db_write` of `progress/now` updates an open Work tab within seconds, without a reload.
- `publish_files` with `files: []` and a `remove` list removes just those files; the page and its capabilities stay.
- The real `list_files` output (plain JSON) reads with `supersteward.py stale`; the real `db_query` output (a summary line, then one JSON document per line inside a tag) reads with `supersteward.py answered`, whole or as the bare lines.
- Improve: the first use asks the reviewer "Give this artifact access? … Allow use of Claude"; after that the rewrite streams in and *Use this* applies it. (Up to 0.5.1 the record also kept `rawNote` and `tidied`; from 0.6 the page saves and sends only the final words.)
- Voice: offered in Chrome and the desktop app's main window, not in the desktop app's browser pane. Each settled phrase lands in the note.
- Send to Claude: the first use asks to allow comments; then one comment, marked as sent to Claude, reaches the session that published the page, and the cards in it are marked sent.

Seen with 0.4 on 12 Dec 2026, history kept as it was seen (the private test artifact, then titled "Supersteward 0.4 · test"; phone width, Light and Dark, in the desktop app's browser pane):
- A pick saves; after a reload it comes back and its card starts folded to one line; tapping the line opens the card.
- None of these shows its toast with Undo; Undo takes it back and saves.
- Storage works in the artifact's frame: a Details opened on one visit started open after a reload. The artifacts guide says storage may be missing or throw, so the page wraps it and falls back to Details closed.

Seen with 0.4's second batch on 12 Dec 2026 (the same private artifact, phone width 375, Light and Dark, the desktop app's browser pane):
- An answered card started folded, with Answered on its row. None of these and Decide later sat under Claude's pick, beside the note.
- Tapping a chosen pick again cleared it, and the card saved.
- The page's frame has an origin of its own for each artifact (`<slug>.frame.claudeusercontent.com`), with the version only in its path, so what the page keeps on the device survives a republish: after republishing, no card showed New, and a piece of work seen before it wasn't New after it.
- `supersteward.py work add`, then `sync` and `db_write` of `progress/now`: the open page's Work showed the new piece with New and Not checked, without a reload.
- Insights (since removed) led with What moved, in Light and Dark. At 375 px a usual figure broke across two lines; it's kept whole since.

Seen with 0.4's review fixes on 12 Dec 2026 (the same private artifact, phone width 375, the desktop app's browser pane):
- Before the republish, What moved led with "Waiting on you · 16 times the usual" in red, for a round still waiting after eight days. After it, What moved named only Time to prepare (green), and the waiting showed only behind Details, its bars unmarked. No console errors.

## Things to know
- Consent prompts (Claude, comments, voice) are the reviewer's to answer. An agent testing the page must not click Allow for them.
- `watch` from a desktop session answers `not_armed`: only the publishing session receives the page's comments there.
- A send is a comment sent to Claude, and on 19 Dec 2026 the Claude in claude.ai answered one first, within two minutes, and republished the page with its own edit of it. So before you publish, compare `get_artifact`'s version with your last publish and read any change you didn't make; a later build replaces it. `reply_comment` in that thread then refuses with `summon_already_answered`, naming the standing reply as your own: reply with `continues_reply_id` set to it.
- Once the owner shares the page publicly, every publish and `db_write` needs `shared_live: "public"` (and `artifact_title` on publishes), and replies go through `reply_shared_comment`. Test comments on a public page are public: ask first.
- A page that uses the db gets no automatic gallery picture.
- Resolved threads are hidden: the comments panel says "No open comments" and offers "Show 1 resolved". Resolving right after replying hid the reply from the reviewer, so Supersteward leaves the thread open until they've seen it.
- The page can open on the tab it showed last, so fields drawn in a hidden tab must measure again when it opens (fixed in 0.3).
- A reload can keep its scroll position, so the page must not fold a card the reader is looking at when the answers arrive (fixed in 0.4).
- The page's db has no version check and no transactions: `set` replaces the whole record, last writer wins, and a read can return an older copy. So each save reads the card's record first and joins it field by field, and each record carries `rev`, a revision that only goes up when its answer changes, so an older copy is never taken for a newer answer and no device's clock decides which is newer. Two saves at the same moment can still both read first, and then the later replaces the earlier: each record also says which tab saved it (`by`) and how many saves of each tab it holds (`writes`), and each tab reads a card again two seconds after saving it, so the tab whose save was replaced joins the two and saves again. Without a version check the page can't stop the replacing itself, only repair it while that tab is open.
- Leaving the page (pagehide) or hiding it (visibilitychange) may be the last moment the page runs, with no time for a read to come back: answers still waiting to save are written then without the read, from what the page last read plus its own changes.
- `comments` only writes: a page can post and reply, never read threads, replies or whether one is resolved (its own docs: the shell renders every thread). So the page's Claude replied comes from the live progress record Claude writes (`references/answers.md`), not from the thread.
- Every db call in the page goes through its `store` (this round's answers, one answer, saving one, writing a send's record, the send lease, the live progress record) and every comment call through its line to the agent, both made by the claude.ai adapter (`claudeHost`), so nothing else in `page.js` uses the runtime's own shapes. Another host gives its own adapter (`references/hosts.md`).
- Before anything posts, the page reads fresh: a query or document answered from the browser's cache (`metadata.fromCache`) is refused, and nothing is sent.
- The send lease is the db's `acquire` on `answers/<round>--lease.send` (holder: the tab; 20 s, renewed before each part, set to 1 s when done). Where `acquire` is missing, the page sends nothing and says to ask Claude in chat (`references/answers.md`).
- Voice in the desktop app's browser pane: on one visit it wasn't offered; on a later visit the same day the page did get the dictation capability there (its microphone showed active, and the line for a window without voice didn't appear). It wasn't tapped, because the first start asks for consent, so whether voice then works in the pane is not seen.

## From the capabilities' own docs, not yet seen live
- A reviewer who declines "Allow use of Claude" gets `not_granted` for the rest of that view; a reload asks again. The page shows Improve dimmed and says so.
- Refused voice stands until it's changed in the artifact's Permissions menu, or the browser is blocking the microphone. The page shows the microphone dimmed and says where to allow it.
- Dictation isn't offered in Safari, Firefox, the Claude mobile apps, desktop windows other than the main one, older desktop apps, or to viewers outside the artifact's organization. For an editor signed in there, the page shows the microphone dimmed and says where voice works; it can't tell which of these applies.

- A live listener keeps at it by itself while the store can't be reached, in silence; an error ends it for good, and only a new one recovers (`unavailable`: the page's host didn't answer while it was set up). `revoked` is final for the visit, though the store may come back. So the page asks again only after an error, stops the old listener first, and takes a copy from the device's cache (`metadata.fromCache`) for no sign that the line works.

## Not yet seen live
- Live updates coming back by themselves (`references/progress.md`, When the live line drops): checked with the stand-in (flow `w-relive`), not on claude.ai.
- 0.11's Back closing full screen: opening it adds a step to the browser's history at the same address (`pushState`), Back takes it out and closes, and any other way of closing takes the step out itself. Checked with the stand-in in Chromium and Safari's engine (flow `w-back`). Not seen: whether Back reaches the page's own frame on claude.ai, and what the phone app's Back does. Where the frame refuses history, full screen opens and closes as before. While Mark up is on or the picture is zoomed in, a touch that starts within 24 px of the screen's side edge is stopped (`preventDefault` on `touchstart`), so a phone's back swipe shouldn't close it in the middle of a mark or a drag; any other time that swipe closes it. That the phone heeds this is not yet seen on a phone.
- 0.7's seen marks (`seen/marks`), written a moment after something comes on screen: checked with the stand-in on two devices (`check_page.mjs` flow `v-new`), not on claude.ai. The last look kept in the same record for While you were away (0.11): the same, flow `z-away`.
- The browser's own question before the page goes while marks aren't sent (`beforeunload`, `references/answers.md`, **marks**): checked with the stand-in in Chromium and Safari's engine (flow `w-draw-leave`). Not seen: whether it shows in claude.ai's frame, or on a phone. In a frame whose `sandbox` leaves out `allow-modals`, neither engine asked (a bare test frame), so nothing rests on it: the page's own Reload asks in the bar, and Mark up and What goes say how long marks are kept.
- Each tab's place found again after a reload (kept in `sessionStorage` as the page goes, `references/progress.md`): checked with the stand-in in two browser engines (flows `w-tabs`, `w-rounds-place`), not in claude.ai's own frame.
- 0.7's dictation words under the note (Starting, Listening, Finishing, Finished, Voice stopped): drawn from `onState` as the capability's own types describe it (starting, listening, finishing, then idle with a reason), and checked with a stand-in that follows them (flow `x-dictation`). The platform shows its own Listening control too; how the two sit together on claude.ai is not seen.
- 0.7's Send bar: Reload (beside "started a newer round" or "changed this round") reloads the page's own frame; whether a frame reload on claude.ai shows the newer version is not seen. Send above the keyboard follows the visual viewport, checked with a stand-in that shrinks it (flow `send-keyboard`), not on a phone.
- 0.6's edit records (`<round>--edit.<card>.<visit>.<n>`), one per save: their number and the db's limits on claude.ai are not seen.
- 0.6's send records (record contract v3, `references/answers.md`): the send itself (`<round>--send.<id>`), written once before anything posts, and per part an attempt (`.<i>.try.<visit>`) written before it posts, a confirmation (`.<i>.ok.<visit>`) after, and a drop (`.drop`); the send lease; a cut-short send that stays after a reload; Send stopping when another device changed an answer or Claude changed the round. Checked with the stand-in (its `acquire` follows the runtime's docs) and with `supersteward.py answered` on saved records, not on claude.ai.
- Two answers saved, two answers sent, and Accepted in chat and Claude replied drawn from `entries` and `settled` in the live record: `supersteward.py`'s side is checked in `test_supersteward.py`; not seen on claude.ai.
- People who can open the page can read the `answers` records (the db follows the artifact's sharing); the page says so under the answers. The exact audience on a shared page is from the docs, not seen.
- Long answers split into a comment plus replies (`comments.reply` after `sendToClaude`); checked only with the stand-in.
- 0.7's host adapter: on claude.ai the page makes its adapter from the runtime (`references/hosts.md`); the wording it gives (Claude, Comments) is the wording before 0.7, apart from receipts, which now read **Sent to Claude 08:14**. Checked with the stand-in, not on claude.ai.
- Sent to Claude 08:14 and Claude replied on a folded row: they need a real Send, whose first use asks the reviewer to allow comments. Checked with the stand-in, and `supersteward.py answered --send <id> --status replied` then `sync` checked in `test_supersteward.py`.
- Picking with Space and Enter, moving between a radio group's options with the arrow keys, and how a screen reader announces the radio group: checked with the stand-in only (the page's frame isn't in the browser pane's accessibility tree).
- Two tabs saving one card at the same moment, a save on leaving the page right after typing, and a read of the answers that answers after the page stopped waiting: checked with the stand-in (two tabs on one shared db in `check_page.mjs`) and in simulations of the page's own code, not on claude.ai.
