# Publishing the page

The page is a claude.ai artifact, published with the artifacts tools (`publish_files`, `declare_capabilities`, `get_artifact`, `list_files`). If your tools offer a `guide`, read its pages topic once per session before the first publish.

Publish only a page that built cleanly and passed `check_page.mjs`, after you've looked at its screenshots.

## The first publish of a new page

1. `supersteward.py build supersteward`. Until `published.json` records a slug, the plan treats the artifact as new: it sends every file, removes nothing, and puts `index.html` in the first call, because a new artifact needs it.
2. Call `publish_files` with the first call's `files` (each `{as, path}` exactly as listed), no slug, `title` = the config's title, and a one-word `icon` such as `checklist`.
3. For each further call: `publish_files` with `slug`, `base_version` (the version the last call returned) and that call's `files`.
4. Declare the capabilities, the page's whole declaration in one call, with `base_version` from the last publish:
   `{"db": {}, "comments": {}, "dictation": {}, "sample": {}}`.
   Without this step nobody can answer anything, though the page looks finished: open it afterwards and check that an option can be picked.
   Declaring publishes a new version: use the version it returns next time, or read it with `get_artifact`.
5. `supersteward.py published supersteward --slug <slug> --url <url>`. This remembers the artifact, which files it now holds (so the next build sends only what changed) and each card as published, by its `sig`, from `out/publish.json` (so `answered --use-drafts` reads drafts against the cards the reviewer saw; it keeps every version published in this round, and starts again when the round changes), and stamps the round's publish time in `costs.json`.
6. Put the live progress record in the db (`references/progress.md`: sync, then `db_write` `progress/now`), so Progress updates without republishing.
7. Tell the reviewer, in a sentence, what's waiting (how many cards, about what), and give the link. The artifact is private to its owner until the owner shares it from claude.ai; you can't share it.

## Each later round

1. `supersteward.py build supersteward`. The plan sends only new or changed media, puts `index.html` in the last call (so the page appears once its media is there) and lists files to remove on the last call. If adding before removing would take the artifact past 512 files on the way, the old files go in a first call of their own instead.
2. `get_artifact` for the live `version` and the `read` value. If `read` is `users`, `org` or `public`, pass it as `shared_live` on every publish.
3. Make sure the artifact holds only what the page uses: save `list_files`'s result to a file and run `supersteward.py stale supersteward <file>`. Add anything it prints to the last call's `remove`. (This catches files left by a publish that failed half-way, or by someone else.)
4. Run the calls in order, each with `slug` and the `base_version` the previous call returned.
5. `supersteward.py published supersteward`.

The capabilities stay declared across publishes. Declare again only when the set changes, by the server's rule: a page gaining a capability is declared first, then published; a page losing one is published first, then declared.

## Built twice

`build` builds the page a second time from scratch before it writes anything: a new Python process reads the same folder at the first build's clock and writes into a temporary folder of its own, and the two outputs (`index.html`, `progress.json`, `pane.json`, `publish.json`) are compared byte for byte. The clock is read once and shared, so the progress record's `seq` and time and the plan's time are the same in both; everything else must come from the folder alone. The record is brought up to date once, before both (a round nobody started, the session's transcripts), and the second build changes nothing in the folder.

- **The same**: the files are written to `out/` and the build says how long the second build took (about a third of a second on the example).
- **Different**: the build stops with exit 1, naming the first file that differs and its line. Nothing is written, and an older `out/publish.json` is taken away, so nothing reads as ready to publish. Build again; if it differs again, publish nothing and say so: the build hangs on something besides its folder.
- **The second build can't run** (it stops, crashes or takes over ten minutes): the build stops with exit 2, the same way.
- **The folder changed while building** (a helper's `work update`, a `sync`): the files are looked at (size, last write) as the first build starts, once its own writes are done and after the second build. If any changed, other than what the first build wrote itself (`costs.json`, film posters), the two builds read different folders, and a difference or a stop says so instead, naming the files: exit 1, nothing written, the plan taken away. Build again once nothing else is writing to the folder; this is no fault of the build.

## What build and sync refuse

Whoever the page is shared with can read all of it, the db included. So before writing anything, `build` and `sync` look through every string that would go there, also where it is written for JSON, HTML or a web address, for keys and tokens by their shape (Anthropic, OpenAI, GitHub, GitLab, AWS, Google, Slack, Stripe, npm, Hugging Face, signed web tokens, private keys) and for home and temporary folders. They stop with the file, the line and the kind of thing, never the value.

- Write a path from the repository's folder. One that is fine to show (`/home/node` in a container) goes in `config.json`: `"allowPaths": ["/home/node"]`. A key can't be allowed.
- `--secrets .env` also looks for the values in a NAME=value file (8 characters or more). They are never printed or kept.
- It can't see inside pictures and films, and it knows nothing of names, customers or unannounced plans: look at those yourself. The reviewer's own answers are left out, since they wrote them on the page.

## When a call fails

- **Conflict** (someone published since your `base_version`): read the live version with `get_artifact` and send the same files again with it. Never rebuild with old content over a newer page.
- **A failure part-way**: calls that succeeded are live. Retry the failed call and the ones after it; run `supersteward.py published` only when all have succeeded.
- **Too many files**: the build stops before an artifact would pass 512. Show fewer options, drop posters you don't need by using stills, or start a new artifact for a new phase of work.

## What the capabilities do on the page

| Capability | On the page | Without it |
| --- | --- | --- |
| `db` | Saves picks and notes as the reviewer goes (collection `answers`), each save joined with what is already saved so two tabs don't overwrite each other (a save replaced by one made at the same moment is joined again by its tab two seconds later, if it's still open), and holds the live progress record (`progress/now`), with the sends you've settled. Notes open for typing once the saved answers have arrived. | Nothing saves; the page says it can't save answers yet, to sign in, or if signed in already to ask Claude to switch saving on (it can't tell the two apart), and Work shows the copy built into the page. |
| `comments` | **Send to Claude**: one send with every new answer (one comment, or a few in one thread when long), forwarded by the Claude desktop app to the session watching the page. | Answers stay saved as drafts, and drafts are not answers. Use them only when the reviewer tells you in chat to use their saved answers (`answered --use-drafts`: `references/answers.md`). Comments being unavailable never stands in for their word. |
| `dictation` | The microphone beside every note. While it works, the note says where it is (Starting, Listening and how to stop, Finishing, Finished or Voice stopped), and the microphone shows a stop square until it is done. | Typing only. For an editor signed in where voice isn't offered (Safari, the Claude apps, a desktop window other than the main one), the microphone shows dimmed and says where voice works; after the reviewer refuses voice, it says where to allow it again. |
| `sample` | **Improve**: Claude rewrites a rough note into a clear one, shown with the words it changed (removed struck through, added underlined, and how many changes) until the reviewer takes it or keeps theirs; only the rewrite's plain words go into the note. claude.ai asks the reviewer to allow it the first time. | Hidden. After the reviewer says no to Claude, Improve shows dimmed and says a reload asks again. |

Send to Claude works for editors of the artifact, and only while a Claude session can receive it; the page says so when it can't, and the answers wait in the db as drafts until the reviewer sends them, or tells you in chat to use them. Publishing from a session sets up that session's watch on the page (the publish result says so), so publish from the session that will read the answers. `watch` arms only cloud sessions: from a desktop session it answers `not_armed` (reason `no_address`), so a desktop session that didn't publish the page can't take over its notifications that way. Every session still reads the threads and the db at the reviewer's next message.

Pages published before version 0.3 also declared `assets` for the Board. Publish the new page first, then declare the four above: a capability a page loses is declared after the publish.

A page that uses the db gets no automatic gallery picture on claude.ai (the publish says so). That's expected; add one only if the reviewer asks.
