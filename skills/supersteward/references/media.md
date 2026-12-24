# Page-ready media

The page plays on phones (the Claude iOS app, Safari) and desktops. What every one of them shows, and what the build accepts:

- **Films**: MP4, H.264, `yuv420p` pixels, index at the front (`+faststart`) so playback starts at once. At least half a second long. Films never start by themselves and never loop. On a card or a Work row a film shows its poster; **Play** on its corner ("Play <name>") plays it once there, muted, then offers Play again over the last frame; Pause stands there while it plays. One film plays at a time, and one scrolled out of sight pauses. A tap elsewhere on the picture opens the full-screen viewer, where the film plays once too. With Reduce Motion the viewer waits for Play (turned on while a film plays there, it stops at once; turned off, that one plays on unless you paused, stepped or scrubbed it). The viewer adds ¼×, ½× and 1× speed (named Quarter, Half and Full speed to a screen reader) and frame steps (`,` `.`), so you never need slowed copies. Its scrubber tells a screen reader where the film is in words ("1.25 seconds of 4.20 seconds"), and a pause or a frame step says the time once.
- **Stills**: JPEG, PNG, WebP or GIF. A GIF plays as it is on a look card; for a card about motion, turn it into a film (`supersteward.py media loop.gif --as film`): smaller, sharper, and it gets the viewer's ¼× and frame stepping.
- **The viewer**: a film or still opens full screen in a dialog named by what it shows and described by its place ("How a new card arrives in the list · 2 of 3"); each step to another option says the new place, then what it shows ("Fades and rises, 2 of 3. The card fades in from below."), from the option's `alt` (`references/cards.md`), which also names the picture or film wherever it stands. Both status lines and a toast, Undo included, show inside it, above its controls, and Undo's ring drains on as it opens and closes. On a phone its buttons are 44 px and its arrows 48, and the scrubber is a 44 px band: upright, the screen's width over play and the frame steps; on its side, beside play, so the film keeps its height. The picture shrinks to fit the room they leave, never cut off. A pinch zooms about the fingers and carries the picture with them as they move; lifting one finger, the other moves it on. The browser's Back closes it, as its Close does, and leaves the page where it was. On a verdict card it holds **Approve** and **Needs changes** too, the same two choices as the card's. A still says how to zoom, in the words for touch or for a mouse; only a film names the frame and play keys. On a phone the arrows sit below the picture, at the ends of the tip's line, under a row with the three actions. Zoomed in, Shift and an arrow (or up and down alone) move the picture; left and right alone still go to the other option at the same spot. A film the browser won't start says so and stays on its still. Stepping by one frame has its own icons, apart from the arrows between options, and the arrow keys' tip shows only with more than one option. A picture that opens larger has a small sign in its bottom-right corner (on hover and focus with a mouse).
- **Two stills of one size**: where a `look` card has exactly two options, both stills of the same pixel size (and for Work's before and after, `progress.md`), the page offers **Both** (first: two equal columns, or one under the other on a phone) or **Slider**: both in one frame, a line across it, the first's part on the left and the second's on the right, their names in the top corners (each fading once the line covers its side). A drag sideways or a tap moves the line; up and down still scrolls the page. The keyboard and a screen reader have it as a range ("How much of Green shows, 50%": arrows, Home, End). It picks nothing: each option keeps its caption, Pick and note under the frame. **Full screen** beside the switch opens the slider in the viewer, which has its own switch, **One at a time** or **Slider**, for the same pairs; with both up it offers no Pick, note or Mark up, which are one at a time. Both switches are kept while the page is open, never longer. Never for films, wordings or stills of different sizes, so capture both from the same screen at the same size.
- **Mark-up**: on a card's still (never a film, a Work picture or a version sent back), **Mark up** lets the reviewer draw on the picture, over it at any zoom, in their selection blue on a white edge; a drag draws a mark (two fingers still zoom, a double-click doesn't), **Undo mark** takes the last back. At most 24 marks a still, each kept as up to 64 points. The marks are the reviewer's own: kept on the page only while it is open, never saved, and sent only with that card's answer, leaving the picture once that part is confirmed; while marking, the hint says where they will go (`references/answers.md`). A mark button that goes while it has focus hands focus on within the viewer. Read them on the still itself: the comment says where each lies.
- **Flipping between options**: in full screen a step to the next option keeps the spot. Two stills of one shape (width to height within 1%) keep the zoom and the place, as a share of the picture; two films keep the moment, the speed, and playing or paused (a shorter one stops at its own end, and the next plays on from the moment it was left; a film Reduce Motion holds stays held). The one shown stays, under its own name, until the next is ready, and until a mark being drawn on it is finished; a film slower than a second and a half goes up as its own still, called Loading until it is there. It starts whole when full screen opens, between a still and a film, and where the shapes differ, so capture options at one size and start films together: then a flip shows only what differs. The slider starts whole too; one picture after it stands where the slider was zoomed to, or where it was left.
- **Loading and failing**: a tile says Loading picture or Loading film until it has loaded (busy, and in words, to a screen reader), then is named for what it opens. One that can't load says Couldn't load this film (or picture) in its place and in its name, said once out loud in each place it stands, a card or a Work row (a row drawn again loads afresh but doesn't say it again), and each time full screen shows it. The tile itself becomes Try again: it fetches the same file afresh in place, keeps the keyboard there and says how it went; a film tried again plays again if it's the one on screen. Full screen has a Try again button of its own, and a still tried again there zooms and pans as any other.
- **Not accepted**: MOV, M4V, WebM, HEIC, AVIF, TIFF, including a HEIC file renamed `.jpg` (the build reads the format inside). Convert them with `supersteward.py media`. (HEIC and AVIF also stop the page from being opened outside the owner's organization.)
- **Large screenshots go up lighter**: a PNG of 100 KB or more is sent as a copy of 256 colours, made with ffmpeg, when that saves at least a fifth and no spot of it looks different: every 16 px square is within 1 of 255 on average and every point within 24, see-through parts included. (An average over the whole picture is not enough: it hides a small patch of colour gone wrong on a white page.) Where a spot would show, the very same points are packed better instead, when that saves a tenth. Your file is never changed, and the round's records keep its own fingerprint, so an answer stands. A photo, and a small, moving or 16-bit PNG, goes up as it is. The build says how much was saved, and names a picture no copy could be made of.
- **File names**: letters, digits, `-`, `_`, `.` and `/` only, since they go into web addresses as they are. `supersteward.py media` writes names like that.

## Sizes and counts

| Limit | Value | Where it comes from |
| --- | --- | --- |
| One file | 32 MiB, hard | `publish_files` refuses bigger files; the build stops. |
| One film | 16 MB, a warning | Slow on a phone over mobile data. Trim, or lower `--max-side`. Set `limits.filmMB` in the config to change it. |
| One still | 6 MB, a warning | `limits.stillMB`. |
| One publish call | 256 files and 64 MiB | The build splits the upload into calls. |
| One artifact | 512 files | Posters count. The build stops above 512 and warns above 400; files the page no longer uses are removed at each publish. |

## Commands

```
supersteward.py media <files…> [--out supersteward/media] [--as film|still] [--max-side N] [--crf 23] [--fps N] [--from S] [--to S] [--keep-audio]
```

Films come out as `<name>.mp4` with `<name>.poster.jpg`, the longer side at most 1600 px, sound removed (the page plays films muted). Stills come out as JPEG, or PNG where there's transparency (`--format` to choose), the longer side at most 2400 px so they stay sharp when zoomed. `--max-side` changes either. If the output would overwrite the input, `-web` is added to its name.

```
supersteward.py compare before.mov after.mov --out supersteward/media/x-compare.mp4 [--height 1280] [--gap 16] [--gap-color "#F5F5F7"]
```

Two films side by side at the same height and frame rate; the shorter holds its last frame until the longer ends.

```
supersteward.py sheets supersteward [--card ID] [--frames 10] [--width 240] [--from S] [--to S]
```

A contact sheet for each card with a film, `out/sheets/<card id>.png`: each of the card's films a row of frames, top to bottom in the card's order, the frames on screen at even moments from its first frame to its last (or from `--from` to `--to`, when the motion takes a moment of a longer film), on a plain grey. The moments are the times the film shows its frames, so a screen recording whose rate changes, or a film trimmed without re-encoding, is sampled as it plays; a frame the film holds on screen across several moments fills each of their tiles, so a stall shows as one, and every row has the same number of tiles at the same moments. If ffmpeg gives fewer tiles than there are moments, it stops and makes no sheet. It holds nothing else: no title, label or time, so a fresh look sees only what the films show. What it prints (each row's film, its tile count, first and last second, spacing, and how many different frames when a frame repeats) is for you, not the fresh look. Run for the whole round, it also removes the sheets of cards the round no longer has; `--card` makes just one (again for more). Without ffmpeg it stops and says how to install it.

A piece of work can show the same pair as two files (`work … --before media/old.mp4 --after media/new.mp4`, see `progress.md`): make both at one size, from the same steps.

The build makes each film's poster at 0.25 s, or at the card option's `posterAt`. Pick a frame that shows what the film is about: the poster is what stands on the page until the reviewer presses Play. A frame that is almost one flat colour is swapped for a later one that isn't; a `posterAt` you give is kept, and the build warns when it is flat.

## Recording

- **iOS Simulator**: `xcrun simctl io <device> recordVideo --codec=h264 take.mov`, stop with Ctrl-C. Use a Simulator you don't mind changing: UI tests and recordings write to its data.
- **Android emulator or device**: `adb shell screenrecord /sdcard/take.mp4`, then `adb pull`.
- **Web**: Playwright's `recordVideo` context option, or the browser's own screen recording.
- **Mac screen**: `screencapture -v take.mov`, or the Screenshot app.

Then `supersteward.py media take.mov --out supersteward/media --from 1.2 --to 4.0` keeps just the moment. Crop to the part that matters with ffmpeg (`-vf crop=w:h:x:y`) before running `media` if the screen is mostly empty.

Keep films under about ten seconds: the reviewer watches each through once. When two options differ in timing, film both from the same starting state so they line up.

## Checking a film before it goes up

- `ffprobe -v error -show_entries stream=codec_name,pix_fmt,width,height:format=duration -of csv=p=0 film.mp4` should say `h264` and `yuv420p`.
- A frame sheet shows motion at a glance: `supersteward.py sheets supersteward` makes one for every card with a film, from each film's whole length (above). Make it again after any film changes; `build` warns when a card's sheet is older than one of its films.
- Hand that card's sheet (or the film itself) and nothing else to a fresh look (a subagent or a new session) before the card says Verified: no card text, notes or reasons beside it, so it reports what is there rather than what you meant (`references/cards.md`).
- Look at the posters in `check_page.mjs`'s screenshots: every tile should show something.
