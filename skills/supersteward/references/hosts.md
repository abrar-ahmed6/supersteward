# What a host must offer

Supersteward runs on claude.ai today, and only there. This page is the contract another host (ChatGPT, Codex, a page you serve yourself) would have to meet, so that moving it is writing one adapter and not a second Supersteward. **No other adapter is built yet.** What claude.ai itself was seen to do is in `references/runtime.md`.

There are two seams, one on each side of the page:

- **The page's**: `store` and `toClaude` near the top of `template/page.js`. Every call to the host's storage and to the agent goes through them; nothing else in the page uses the host's own shapes.
- **The agent's**: `supersteward.py` reads a saved copy of the answers (`answered --db FILE`) and writes the live record (`out/progress.json`). It never talks to a host itself; the agent carries the files.

## The page's side

| The page calls | It must | If the host can't |
| --- | --- | --- |
| `store.connect()` | Say whether this viewer may read and save | `false`: the page is read-only and says so |
| `store.roundAnswers(round, fresh)` | Give every record of the round as `[{id, data}]`. With `fresh`, only what the store itself holds now, never a cache: throw instead | Nothing is sent |
| `store.answer(id)` | One record, or `null` | Nothing saves over it |
| `store.saveAnswer(id, body)`, `store.put(id, body)` | Replace one whole record, and resolve only once it is stored | The page says Not saved |
| `store.lease(round, holder, ms)` | `true` for one holder at a time, until it ends or `ms` passes; `false` to everyone else | `null`: no lease. The page must then keep the drafts and offer chat instead of sending |
| `store.seenMarks()`, `store.keepMarks(body)` | Read and replace one shared record of what has been on screen | New and Updated stay per device |
| `store.progressNow()` | The live record as stored now, never from a cache, or `null` | Nothing is sent |
| `store.watchProgress(fn)` | Call `fn(record)` on each change, `fn({})` when it works and there is none yet, `fn(null, error)` when the line drops; return a way to stop | The page says live updates stopped, and offers Reconnect |
| `toClaude.can()` | `available`, or why not: `no_session`, `writers_only`, `off` | Answers stay drafts; the bar says why |
| `toClaude.start(text)` → `{threadId, commentId}`, `toClaude.reply(threadId, text)` → `{commentId}` | Deliver the words as the reviewer's, and return an id only when they were taken. An error means not taken; no answer means unknown | Unknown delivery is never posted again by itself |
| `dictation`, `sample` | Optional: voice, and Improve | Hidden, or dimmed with the reason |

## The agent's side

1. **Publish** the built files somewhere the reviewer can open, and know which version is live (`out/publish.json` is the plan; `supersteward.py published` records it).
2. **Hear about a send**, or look for one at each message from the reviewer. A notification may be lost; the records in the store are what counts.
3. **Export the round's records** to a file, unchanged, for `supersteward.py answered --db`.
4. **Reply** where the reviewer will see it, then mark that send `replied`.
5. **Write the live record** (`out/progress.json`) whole, refusing to replace a version newer than the one it read.

## What stays the same on every host

- **Pending is worked out, never stored.** A decision is open while no confirmed send holds an answer to the card as it is now. A host's own "pending" flag may be shown, never trusted over the records.
- **Coming back skips what is settled.** After a pause, a crash or a new session, the agent reads the records and acts only on answers it hasn't settled. Reading twice changes nothing.
- **No answer is not a no, and not a yes.** A reviewer who closes the page, a turn that is interrupted and a request that times out all leave the card open. Only the reviewer's own answer, None of these included, closes it.
- **One writer of state.** The page shows what `supersteward.py` worked out (`entries`, `settled`, `totals`); an adapter passes it on and works out nothing again.
- **A failure has a name.** Keep apart *not there* (no record yet), *refused* (this viewer may not), *unavailable* (the host is down) and *unknown* (it may have gone through). Only the first three can be tried again without asking.
- **The live record says when and how much**: `updated`, `seq` (only goes up) and `totals`.
- **Nothing is picked for the reviewer**, and no adapter adds a way to accept everything at once, whatever the host's own approval buttons do.

## How Codex would map

From the Codex App Server's public documentation, read and not tried. A **thread** is the conversation, a **turn** one piece of work in it, and **items** what happens inside a turn.

| Supersteward | Codex App Server |
| --- | --- |
| The session that reads the answers | A thread: `thread/start`, and `thread/resume` after a break |
| Handing over a send | `turn/start` with the send's text as the user's input |
| Work moving along | `item/started` and `item/completed` update a piece in `work.json`; `turn/completed` ends it |
| A round's decisions | Not its approval requests. `item/commandExecution/requestApproval` and the like ask whether one command may run and hold the turn until answered. A card is a question of taste or direction that may wait for days |
| Answers and the lease | Nothing to map to: the App Server keeps a conversation, not shared records. The adapter needs a store of its own |

So for Codex the missing part is the store, with a lease; a small local server could be both. For ChatGPT, what its apps can store and whether a page can post into a conversation has not been read yet: find that out before planning one.

## Before an adapter counts as working

Run `check_page.mjs` with the adapter in place of its stand-in, and see these on the real host, with two devices: a send arrives once; a send cut short is finished from the other device; two devices sending at once post once; a save refused says Not saved; live updates that drop say so and come back. Write what was seen, and when, as `references/runtime.md` does.
