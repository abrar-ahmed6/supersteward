# What a host must offer

Supersteward runs on claude.ai today. This page is the contract another host (ChatGPT, Codex, a page you serve yourself) meets by writing one adapter, not a second Supersteward. What claude.ai itself was seen to do is in `references/runtime.md`.

There are two seams, one on each side of the page:

- **The page's**: one adapter, contract version 1, at the top of `template/page.js`. A host that embeds the page sets `window.superstewardHost` before the page's script runs; on claude.ai the page makes the adapter itself from the runtime's capabilities (`claudeHost`). A page opened as a plain file has no host: it shows the round and saves nothing. Nothing else in the page meets a host's own shapes.
- **The agent's**: `supersteward.py` reads a saved copy of the answers (`answered --db FILE`) and writes the live record (`out/progress.json`). It never talks to a host itself; the agent carries the files.

## The adapter

```
window.superstewardHost = {
  v: 1,                       // the contract's version; any other is refused
  id: 'my-host',              // for the host's own use
  name: 'Codex',              // the host, where the reviewer signs in ("open this page signed in to Codex")
  agent: 'Codex',             // who reads the answers: "Send to Codex", "Sent to Codex 08:14", "Codex suggests"
  channel: 'the Codex thread',// where a send lands, when it may not have: "Check the Codex thread before trying again"
  store: { … },               // below
  line: { … },                // optional: no line, no Send (answers stay drafts, and the bar says why)
  dictation: () => …,         // optional: resolves to the voice capability (claude.ai's shape), or null
  sample: () => …,            // optional: resolves to the Improve capability (claude.ai's shape), or null
  voiceWhere: 'Voice works in Chrome.', // optional, one line of 1 to 200 characters, no spaces at either end: where voice works, when dictation gives none here (shown as text)
}
```

Every name is 1 to 40 characters (code points) with no control characters, byte order marks or `< > & "`, and no spaces at either end. An adapter of another version, without a name or an agent, or missing a call the page needs, is refused by name: the page says, on the host's name, what is missing ("This page can't save answers on Codex: its adapter has no store.saveAnswer."), saves nothing and can't send. It is never half used. `check_page.mjs` flow `x-host` runs the page on a stand-in adapter written over plain records (none of claude.ai's shapes) and checks this.

The wording follows the adapter: Send, the receipts and every line the page writes name `agent`, `name` and `channel`; nothing the page writes says Claude on another host. A page with no host names the agent given at build (`config.json` `"agent"`, `Claude` when not set).

## The page's side

The adapter's `store` and `line`; a call marked optional may be left out, and then the page does what the last column says. A call may answer with a value or a promise, and may throw, at once or later; the page treats a throw as that call's failure, as the last column says, and nothing else stops. Only `store.leases` and `store.watchProgress` must answer at once: a `watchProgress` that throws is a live line that dropped. `check_page.mjs` flow `x-host` makes calls throw at once and checks this.

| The page calls | It must | If the host can't |
| --- | --- | --- |
| `store.connect()` | Say whether this viewer may read and save | `false`: the page is read-only and says so |
| `store.roundAnswers(round, fresh)` | Give every record of the round as `[{id, data}]`. With `fresh`, only what the store itself holds now, never a cache: throw instead | Nothing is sent |
| `store.answer(id)` | One record, or `null` | Nothing saves over it |
| `store.saveAnswer(id, body)`, `store.put(id, body)` | Replace one whole record, and resolve only once it is stored | The page says Not saved |
| `store.leases(round)` (optional) | Say at once whether `lease` works here | `false`: as below |
| `store.lease(round, holder, ms)` (optional) | `true` for one holder at a time, until it ends or `ms` passes; `false` to everyone else | `null`: no lease. The page must then keep the drafts and offer chat instead of sending |
| `store.holds(id, body)` | Whether the store itself holds that record, word for word | Nothing is sent |
| `store.remove(id)` (optional) | Remove one record | Nothing is removed |
| `store.seenMarks()`, `store.keepMarks(body)` (optional, both or neither) | Read and replace one shared record of what has been on screen (`{c: {key: 1}, w: {id: signature}, a: {at: ms, w: {id: how it stood}}}`, `a` optional: the last look, for While you were away; a record of another shape is set aside on the device, never read) | New and Updated stay per device |
| `store.progressNow()` | The live record as stored now, never from a cache, or `null` | Nothing is sent |
| `store.watchProgress(fn)` | Call `fn(record)` on each change, `fn({})` when it works and there is none yet, `fn(null, error)` when the line drops; return a way to stop. A dropped line is asked for again by the page, after the old one is stopped, unless the error's `code` says that can't help (`permission_denied`, `forbidden`, `not_granted`, `unauthenticated`, `revoked`, `capability_disabled`, `capability_removed`, `invalid_argument`, `transform_error`). A record that is only this device's copy goes as `fn(record, null, true)`: it is shown, and doesn't count as the line working | The page tries again by itself; if that lasts, it says live updates stopped, and offers Reconnect |
| `line.connect()` | Say whether this viewer has a line to the agent | `false`: Send is off |
| `line.can()` | `available`, or why not: `no_session`, `writers_only`, `off` | Answers stay drafts; the bar says why |
| `line.anchor()`, then `line.start(anchor, text)` → `{threadId, commentId}`, `line.reply(threadId, text)` → `{commentId}` | Deliver the words as the reviewer's, and return an id only when they were taken. An error means not taken; no answer means unknown | Unknown delivery is never posted again by itself |
| `dictation()`, `sample()` (optional) | Voice, and Improve | Hidden; where the adapter gives `voiceWhere` (claude.ai's does), the microphone is dimmed with it |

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
- **A send says where it went.** The page writes the agent's name into each send record (`to`), and its receipts say it: **Sent to Codex 08:14**. A record with no `to` came from a page before 0.7, on claude.ai, and reads Sent to Claude. `supersteward.py answered` keeps `to` with the send and the answer, and `sync` passes it on in `entries`. A `to` that isn't a name makes the record inconsistent, on both sides.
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

So far only claude.ai's adapter has run on a real host. The stand-in adapter of flow `x-host` runs only in `check_page.mjs`.
