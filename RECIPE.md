# Sandboxes

A panel that lists every Docker Sandbox (`sbx`) on this computer and on the other machines Herdr knows, grouped by machine. Each sandbox shows whether it is running, which agent it holds, its folder and when it was last used. A sandbox whose network requests were blocked gets a red "blocked" pill, and opening it names the hosts and why they were refused. A pill in the tab bar shows how many sandboxes are running and a red count of problems, and it opens and closes the panel.

![Sandboxes](preview.png)

The picture shows the mod's sample data (`demo: true`), not real sandboxes.

## What you see

**The tab-bar pill** sits in a 76px-wide block in the tab bar. It is 26px high with 6px corners and 12px text: a cube icon (14px), then the number of running sandboxes when there is at least one. When something is wrong, a red badge follows (15px high, 8px corners, 10px semibold, `ansi1` background with `background`-colored text) holding the number of problems. The pill is `muted` text on `chrome`; while the panel is showing it is `foreground` text on `selected`.

**The panel** is a card: 10px corners, `background` fill, 1px `border`. Top to bottom:

1. **Header**, 40px high with a 1px `border` line under it: the cube icon (15px, `muted`), "Sandboxes" in 13px semibold, and a 24px refresh button at the right. While machines are being asked, the refresh icon is a turning ring.
2. **Filter chips**, 24px high with 7px corners and 12px text: "All", "Running" (6px `ansi2` dot) and "Problems" (6px dot, `ansi1` when there are problems, `dim` otherwise). Each ends with its count in 11px `dim`. The chosen chip has a `selected` fill.
3. **The list**, which scrolls. One group per machine:
   - **Machine line**, 30px: a fold chevron, a laptop icon for "This computer" or a server icon and the machine's name for the others (12px semibold `muted`), a 1px rule, then a note in 11px at the right: "2 of 4 running", "no sandboxes", "sbx not installed", the machine's state when it is not connected ("asleep"), "daemon stopped" in `ansi3`, "unreachable" in `ansi3`, or "error" in `ansi1`.
   - **Machine problems**, one line each with a warning triangle: red (`ansi1`) for an sbx command that failed or a failed `sbx diagnose` check, amber (`ansi3`) for approvals that belong to no listed sandbox or an unreadable policy log, `muted` for a stopped daemon. A second line in 11px `dim` gives the detail or the command that fixes it.
   - **Sandbox rows**, two lines each. Line one: a status dot, the name (13px medium), then pills (18px high, 5px corners, 11px text) for problems and for the agent ("claude", "codex"). Line two in 11px `dim`: status and folder with the home folder shortened to `~`, and when it was last used ("2m ago", "3d ago") at the right. A chevron at the far right shows whether the row is open.
   - **Diagnose warnings**, a folded 11px `dim` line: "1 warning from sbx diagnose".

**An open sandbox row** shows, indented 26px:

- **BLOCKED EGRESS** (10px semibold, `ansi1`), with a "Mark seen" button at the right. Each blocked host is two lines: the host and port in the terminal font at 11px, how many times it was tried ("×14") and when last; then in 10px `dim` "waiting for your approval" when sbx is asking about it, the reason sbx gave ("No matching allow rule (default deny)") and the proxy type. At most 8 hosts, then "and N more: sbx policy log NAME".
- **WAITING FOR APPROVAL** (10px semibold, `ansi3`) for approvals that are not about a blocked host: the approval's title, its age and its last detail line.
- **Facts**, a 66px `dim` label and a `muted` value per line: Status, Agent, Workspace, Network ("2 hosts reached, 2 blocked"), Ports, Last used, Created, Image, Auth, Policy ("sandbox scope"), Sessions, Kits, Secrets, ID. Empty ones are left out. Long values are cut with "…" and shown whole in a tooltip.

**As a dialog** (opened from the command palette as "Docker Sandboxes") it is the same list, 560px wide and 600px high, inside Herdr's dialog frame instead of the card.

## How it behaves

This mod does not show Herdr's agent statuses (working, blocked, done, idle). It shows each sandbox's own status from `sbx`:

| Status | Dot |
|---|---|
| running | 8px filled `ansi2` |
| stopped | 8px ring, 1px `dim`; the name is `muted` |
| a status ending in "ing" (creating, stopping) or "pending" | 10px ring turning once every 900 ms, `working` |
| a status containing error, fail, dead, unhealthy or crash | 8px filled `ansi1`, plus a red pill with the status |
| anything else | 8px ring, 1px `ansi3` |

What counts as a problem, and so adds to the red badge and the Problems chip:

- a sandbox with blocked hosts the person has not marked seen: red pill "2 blocked" with a ban icon;
- a sandbox with a pending approval that is not about a blocked host: amber pill "approval";
- a sandbox in an error status;
- each red or amber machine problem line.

A stopped daemon, a machine that is asleep and a machine without sbx are shown but are not problems.

Order inside a machine: sandboxes with problems, then running, then in-between states, then others, then stopped; most recently used first within each.

- **Checking.** Every 15 seconds while the window is visible, and at once when the refresh button is clicked. `sbx diagnose` runs every 5 minutes per machine and on every click of refresh. Each machine's group updates as soon as that machine answers. Nothing is asked while the window is hidden or covered.
- **Click a filter chip**: the list shows all sandboxes, only running ones, or only those with problems. With "Problems" chosen and none found, a green tick and "No problems found" appear under the machines. The choice is remembered.
- **Click a machine line**: folds or unfolds its group.
- **Click a sandbox row**: opens or closes its details; opening loads the extra facts (image, auth, policy, sessions, kits, secrets), at most once every 30 seconds.
- **Click a blocked host**: copies `sbx policy allow network HOST --sandbox NAME` to the clipboard; its second line turns green and reads "Copied the allow command". Nothing is run.
- **Click an approval**: copies `sbx policy approval respond ID --option allow`.
- **Click "Mark seen"**: that sandbox's blocked hosts stop counting. Its pill turns from red to a neutral "2 blocked", the heading turns `dim`, and the badge drops. A host counts again when it is blocked again later. This survives restarts.
- **Click "N warnings from sbx diagnose"**: lists the warnings.
- **Click the tab-bar pill**: shows the panel, or hides it when it is already showing. In a layout with no panel block it opens the dialog.
- **Hover**: rows, chips, hosts and buttons get a `hover` fill. The pill's tooltip reads "Docker Sandboxes: 3 running, 1 problem"; the refresh button's says when it last checked.
- **A toast** appears when a host is blocked that was not blocked at the previous check: "NAME: egress blocked", then the host (and "and 2 more"), and "on MACHINE" for another machine. Clicking it shows the panel. Hosts already blocked when the app starts raise no toast.
- **Command palette**: "Docker Sandboxes" (the dialog), "Toggle the Sandboxes panel", "Refresh sandboxes".

The mod only reads. It never starts, stops, removes or changes a sandbox or a policy.

## Built from

One mod, `mods/sbx/`, no layout and no keys. `mod.json` is `"place": "none"` with a `dialog` overlay 560 wide and three `palette` entries (`mod.open {name: "sbx"}`, `sbx.toggle`, `sbx.refresh`).

Add it to a layout with two blocks. The panel goes wherever the layout keeps side panels; in a clone of Herdr's `main` that is the `panel-body` stack:

```json
{ "id": "sbx", "type": "block", "content": { "mod": "sbx" } }
```

and the pill goes in the tab bar row:

```json
{ "id": "sbx-button", "type": "block", "size": { "px": 76 }, "window_drag": true,
  "content": { "mod": "sbx", "props": { "role": "button" } } }
```

Roles, by `props`:

| props | role |
|---|---|
| none | the list, as a card |
| `{ "role": "button" }` | the tab-bar pill |
| `overlay` present (set by `mod.open`) | the list, as a dialog |
| `"demo": true` on either block | sample sandboxes instead of real ones; nothing is run |

Files:

- `main.js`: the `View`. `init` reads props once, starts a loop on `changed()` that calls `cx.notify()`, a loop on `nextCommand()` (`refresh`, and for the pill `toggle` and `show`), and `cx.timer.every(15000, …)` that skips when `window()?.visible === false`. `render` draws the pill or the list.
- `store.js`: module state shared by every copy. `refresh(force)` lists machines, probes each in parallel and replaces that machine's entry as it answers; `summary()`, `sandboxIssues()`, `machineIssues()`; `markSeen()`; `inspect()`; `demoState()`.
- `format.js`: `time`, `ago`, `shortPath`, `baseName`, `plural`, `firstLine`, `tint`.
- Ten SVGs drawn for the mod, `currentColor` strokes on a 24px grid: `box`, `refresh`, `spinner`, `chevron-right`, `chevron-down`, `ban`, `alert`, `check`, `server`, `laptop`.

`herdr` functions: `exec`, `hc`, `notify`, `shared`, `setShared`, `theme`, `props`, `run`, `layout`, `settings`, `window`, `nextCommand`, `checking`. From `gpui-kit`: `View`, `div`, `svg`; from `gpui-base`: `v_flex`, `h_flex`. Motion is native: `svg(...).spin(900)`.

Commands it runs: `layout.select {stack, child}`, `layout.show {id}`, `layout.hide {id}`, `mod.open {name}`; toasts carry `sbx.show` when a pill copy exists, else `mod.open`.

Programs it runs, all through `exec("sbx", ["--no-input", …, "--json"], { on: machine, timeout: 20000 })`:

| Call | Used for |
|---|---|
| `hc machine ls --json` | the machines (skipping `temporary` ones); only `connected` ones are asked |
| `sbx daemon status` | first: anything but `"running"` ends the probe for that machine |
| `sbx ls` | the sandboxes: `name`, `id`, `agent`, `status`, `workspaces`, `created_at`, `last_used_at` |
| `sbx policy log` | `blocked` and `allowed` entries: `sandbox_id`, `host`, `reason`, `rule`, `proxy_type`, `count`, `first_seen`, `last_seen` |
| `sbx policy approval ls` | pending approvals: `id`, `title`, `detail`, `sandbox_name`, `created_at` |
| `sbx diagnose` (60 s timeout) | checks whose `status` is not `pass` or `skip`; `fail` and `error` are problems, the rest warnings |
| `sbx inspect NAME` | on opening a row: `image`, `auth_mode`, `network_policy.scope`, `sessions`, `kits`, `secrets` |

State: the snapshot lives in `store.js` module scope. Seen blocks live in shared state under `sbx.seen` as `{ "<machine>|<sandbox>|<host>": last_seen in ms }`. The filter is in `localStorage` under `filter`.

The pill finds the panel by walking `layout()` for the block whose `content.mod` is `sbx` without `role: "button"`. From that block it climbs while the parent is a stack or has no other child; the node it stops at is the one shown and hidden, and the first stack on the way is switched to the block.

## Watch out

- **`sbx ls` starts a stopped daemon.** Ask `sbx daemon status` first and stop there when it is not running, or a status panel boots sbx on every machine every 15 seconds. What `daemon status` prints for a stopped daemon was not seen during the build; anything other than `"running"` is treated as stopped.
- **The policy log names a sandbox by its name in `sandbox_id`**, not by the UUID `sbx ls` calls `id`. Match on both.
- **A default-deny block also creates a pending approval** whose `title` is the blocked `host:port`. Shown separately, one refused request reads as two problems and the pills crowd out the name. Fold an approval into its host's row and only list the ones left over.
- **sbx times have nanoseconds** (`…15.699960903Z`). Cut the fraction to three digits before `Date.parse`.
- **`localStorage` belongs to a mod and its props**, so the pill and the panel do not share it. What both must agree on (seen blocks) goes through `shared`; what both display (the snapshot) lives in module scope, and each copy redraws by awaiting a shared promise with its own `cx`.
- **One poller, several copies.** Every copy has a timer; `refresh` returns early when a refresh is running or one finished less than 14 seconds ago. If the copy that started a refresh closes mid-way its task is dropped, so a running refresh older than 45 seconds no longer blocks the next.
- **Module scope starts empty after a save**, so the first check after a reload never toasts.
- **A dialog is as tall as its content** and a `flex_1` scroll list has no height of its own: the first build opened a dialog cut off after nine rows. The dialog root has a fixed height of 600.
- **The pill block must be 76px wide.** At 64 the pill is clipped once the red badge shows.
- **The shipped tab bar restores the right panel per space** only for the ids in shared `workspace.panels`. When the list's block sits in a stack with id `panel-body`, the pill adds the block's id there; without that, switching spaces hides the panel.
- **`herdr-app check` is slow here** (up to 40 seconds for a tiny mod) and never returns inside a sandboxed shell. It writes `gpui-kit.d.ts` and `jsconfig.json` into the folder it checks; leave those out of a shared folder.
- **Nothing is polled while the window is hidden or covered**, so no toast arrives then; blocks show at the next check after the window is visible.
- **A machine needs a layout block to be watched.** With only the palette dialog there is no live copy between openings, so no badge and no toasts.
- `sbx diagnose` makes sbx look for updates over the network; a "could not check for updates" warning is common, which is why warnings stay folded.
- Limits: 8 blocked hosts per sandbox, then a pointer to `sbx policy log`; 20 s per sbx call.
- Only `running` and `stopped` were seen during the build; the other dots go by the words in the status. `ports` in `sbx ls --json` was not seen either: strings are shown as given, objects as `host_ip:host_port → sandbox_port/protocol`.
- Cloud sandboxes (`sbx --cloud`) are not listed.
- With `demo: true` the refresh button does nothing.
- Assumes `sbx` 0.48 or newer for its JSON shapes and `--no-input`; built against 0.55.0 on macOS and 0.51.0 on a Linux machine reached through `hc`.

## Done when

- `herdr-app check mods/sbx` passes, and `herdr-app status` lists no errors with both blocks in the layout.
- The list shows a "This computer" group plus one group per machine from `hc machine ls`, and each count ("1 of 9 running") matches `sbx ls` on that machine.
- A machine without `sbx` reads "sbx not installed" and adds nothing to the badge.
- After a request to a host no rule allows, made inside a running sandbox (`sbx exec NAME -- curl https://some-host.invalid/`), within 15 seconds and without touching the panel: that row shows a red "1 blocked" pill, the Problems chip and the pill's badge go up by one, and a toast names the sandbox and the host.
- Opening that row lists the host with its count, its age and "waiting for your approval · No matching allow rule (default deny)", and the facts fill in with Image, Auth, Policy and Sessions.
- "Mark seen" turns the pill neutral, sets Problems back, and `sbx.seen` in `shared.json` holds the host's key.
- Clicking a blocked host puts `sbx policy allow network HOST --sandbox NAME` on the clipboard.
- `herdr-app do sbx.toggle` hides the panel and shows it again; `herdr-app do sbx.show` shows it and leaves it showing; `herdr-app do mod.open --name sbx` opens a 600px-high dialog that scrolls.
- With `"demo": true` on both blocks the panel shows web-shop with 2 blocked hosts opened, four machines, and a pill reading 3 with a red 1.
