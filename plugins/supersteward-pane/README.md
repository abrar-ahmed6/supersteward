# Supersteward pane

An optional, read-only pane beside the chat in Claude Code: a glance at your Supersteward page without leaving the conversation.

It shows:

- **Decisions**: this round's cards on the review page, each with where your answer stands as Claude has read it (No answer read yet, Sent to Claude, Accepted in chat, Claude replied, Left for later, Withdrawn, Two answers, or Changed since you answered when Claude changed the card after you answered it) and what you decided ("Picked: Warm", "None of these"). Never your notes' words. An answer you have just sent from the page shows here once Claude has read it: until then its card says **No answer read yet**, not that you didn't send it.
- **Work**: each piece of work with its status as Claude last recorded it (Needs you, Stuck, In progress, Being checked, Done), what needs you first. The page also lists a task with an open question under Needs you, whatever its status.
- **Time and cost** for the round: agent tokens, agent time, money, the list price and this week's limit. A figure nobody recorded says **Not recorded**, never 0, and the weekly limit says **Not read since it reset** once its week is over.
- **Open the review page ↗**, a link to the page itself, once it is published.

The pane only shows. To answer, open the review page: answers go through the page alone, exactly as before. The pane has no buttons or fields, writes no file, runs no program, reaches no network and sends nothing to Claude.

The review page itself can't be shown in a pane: Claude Code's panes draw text, boxes and links, not a web page.

## Where it gets its figures

Each time Claude builds or syncs your page (`supersteward.py build` or `sync`), it also writes a small record, `out/pane.json`, in your Supersteward folder. The pane reads that file every few seconds and redraws when it changes; nothing else. "Updated 3m ago" under the round says how fresh it is, and "Not updated since …" once it is over a day old.

## Install it

Installing a plugin changes your Claude Code settings (it adds the plugin to the plugins you've turned on), so it's your choice; Supersteward never installs it for you.

In Claude Code in a terminal (up to date: type `claude update` in your terminal first):

1. Type `/plugin marketplace add abrar-ahmed6/supersteward` and press Enter. If you already installed Supersteward from there, it is added already: go on.
2. Type `/plugin install supersteward-pane@supersteward` and press Enter. This installs it for you in every project on this computer (user scope). To choose another scope first, type `/plugin install supersteward-pane` instead, read its details, and pick a scope. If it asks for the **Supersteward folder**, leave `supersteward` as it is, unless your Supersteward folder has another name: then type that name.
3. Type `/supersteward-pane` and press Enter. The pane opens beside the chat (in a wide terminal) or above the prompt.

The pane's one setting, the **Supersteward folder**, is `supersteward` (the folder Supersteward uses in your project). If yours is another, type `/config`, find **Supersteward folder** and type it there.

In the Claude desktop app, in a local session on the **Code** tab (after step 1 above, in a terminal, so the marketplace is there; the app reads the same settings):

1. Click the **+** button next to the prompt box and choose **Add plugins** (or **Plugins**, then **Browse plugins**).
2. Find **supersteward-pane** and select it.
3. Choose a scope: your user account is the usual one.
4. Type `/supersteward-pane` in the prompt box and press Enter.

It never opens by itself: type `/supersteward-pane` whenever you want it, in any session.

## Turn it off or remove it

In a terminal:

1. Type `/plugin` and press Enter, then press **Tab** until the **Installed** tab shows.
2. Select **supersteward-pane** and press Enter.
3. Choose **Disable plugin** to turn it off, or **Uninstall** to remove it.

In the desktop app, Claude Code's page [Install plugins in the desktop app](https://code.claude.com/docs/en/desktop.md#install-plugins) shows where Disable and Uninstall are.

## What it can reach

`claude plugin validate plugins/supersteward-pane` lists what a plugin's code asks of Claude Code before you install it. For this pane it lists: reading files (`$.fs.stat`, `$.fs.read`, used only on `<your folder>/out/pane.json`), a timer (`$.clock.every`, `$.clock.now`), registering the `/supersteward-pane` command, opening and drawing its pane, and its own on-screen state. Nothing else.

It works where Claude Code draws mods: the terminal, the Code tab of the desktop app and the VS Code extension. Not in `claude -p`, and not in an SSH or WSL session of the desktop app.

## For developers

The pane is a Claude Code mod: a plugin whose hooks module (`hooks/register.tsx`) runs inside Claude Code. The record's shape is `PaneRecord` in `types/index.d.ts`; Supersteward's own checks keep it and `supersteward.py` in step. Check it with:

```
claude plugin validate plugins/supersteward-pane
claude plugin test plugins/supersteward-pane
```

Claude Code's documentation: [Mods overview](https://code.claude.com/docs/en/plugins/mods/overview.md), [Draw in the interface](https://code.claude.com/docs/en/plugins/mods/interface.md), [Plugins reference](https://code.claude.com/docs/en/plugins-reference.md) (the manifest and `userConfig`), [Install plugins](https://code.claude.com/docs/en/plugins/install.md).
