# Sandboxes: a Herdr mod for Docker Sandboxes

A panel for the [Herdr app](https://herdr.dev) that lists every [Docker Sandbox](https://docs.docker.com/ai/sandboxes/) (`sbx`) on this computer and on the other machines Herdr knows. It shows each sandbox's status and tells you when something is wrong, such as a network request that the sandbox's policy blocked.

<img src="preview.png" alt="The Sandboxes panel showing two machines, with one sandbox opened on its blocked hosts" width="380">

The picture shows the mod's built-in sample data, not real sandboxes.

## What you get

- **Every sandbox, grouped by machine.** Status, agent, folder and when it was last used. Machines that are asleep or have no `sbx` are listed too.
- **Blocked egress.** A sandbox whose requests were refused gets a red "blocked" pill. Open the row to see each host, how often it was tried, when, and the reason sbx gave.
- **Other problems.** Pending approvals, `sbx` commands that fail, and failed `sbx diagnose` checks.
- **A tab-bar pill.** The number of running sandboxes, a red count of problems, and a click to show or hide the panel.
- **A toast** when a host is blocked that was not blocked at the last check.
- **Mark seen.** Blocks you have looked at stop counting until they happen again.

The mod only reads. It never starts, stops, removes or changes a sandbox or a policy. Clicking a blocked host copies the `sbx policy allow network …` command for you to run yourself.

## Requirements

- The Herdr app.
- `sbx` 0.48 or newer on each machine you want listed. Built against 0.55.0 on macOS and 0.51.0 on Linux.

## Install

The easiest way is to ask an agent running in Herdr:

> Add the mod from https://github.com/pixelated-au/herdr-sbx

It reads `RECIPE.md`, copies the mod and fits it to your layout.

To do it by hand:

1. Copy `mods/sbx/` to `~/.config/herdr-app/mods/sbx/`.
2. Add the panel to your layout (a file in `~/.config/herdr-app/layouts/`; clone a shipped layout first, since those are read-only). In a clone of `main`, put it in the `panel-body` stack:

   ```json
   { "id": "sbx", "type": "block", "content": { "mod": "sbx" } }
   ```

3. Add the pill to the tab bar row:

   ```json
   { "id": "sbx-button", "type": "block", "size": { "px": 76 }, "window_drag": true,
     "content": { "mod": "sbx", "props": { "role": "button" } } }
   ```

4. Run `herdr-app check ~/.config/herdr-app/mods/sbx`.

Without any layout block the list still opens as a dialog from the command palette ("Docker Sandboxes"), but nothing is watched between openings, so there is no badge and no toasts.

## Commands

| Command | What it does |
|---|---|
| `sbx.toggle` | Shows or hides the panel |
| `sbx.show` | Shows the panel |
| `sbx.refresh` | Checks every machine now |
| `mod.open {name: "sbx"}` | Opens the list as a dialog |

The first three are also in the command palette. No keys are bound; to add one, put something like `"cmd-shift-b": "sbx.toggle"` in the `global` section of `keys.json`.

## What it runs

The mod makes no network requests of its own. It runs these programs, on this computer and, through Herdr, on your connected machines:

- `hc machine ls` to find the machines.
- `sbx daemon status`, `sbx ls`, `sbx policy log` and `sbx policy approval ls` every 15 seconds while the window is visible.
- `sbx diagnose` every 5 minutes. This makes sbx look for updates over the network.
- `sbx inspect NAME` when you open a sandbox's row.

If a machine's sandbox daemon is stopped, the mod says so and leaves it stopped.

## Sample data

Add `"demo": true` to either block's props to see made-up sandboxes instead of your own. Nothing is run in that mode. It is useful for screenshots.

```json
{ "mod": "sbx", "props": { "demo": true } }
```

## Limits

- Cloud sandboxes (`sbx --cloud`) are not listed.
- A sandbox row shows at most 8 blocked hosts, then points you to `sbx policy log`.
- Nothing is checked while the window is hidden or covered.

## Building it yourself

[`RECIPE.md`](RECIPE.md) is the full brief: what the mod looks like, how it behaves, what it is built from and what tripped the first build up. An agent with an empty folder can build the mod from it.
