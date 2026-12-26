# Oz Lab frontend

A personal build of the T3 Code web UI with extra beta features. Use it in T3 Code Desktop
through the custom frontend hot-swap (see `docs/user/custom-frontends.md`), or in the browser
next to a `t3 serve` server (below). Every feature sits behind its own switch in
**Settings → Labs → Oz Lab** (grouped as Threads, Sidebar and spaces, Panels) and starts off. With everything off it behaves like the stock UI
of the nightly it is based on.

## Swap it in (T3 Code Desktop)

Needs a desktop build that has **View → Use Custom Frontend…** (nightly 0.1.16-nightly.20261210
or newer). On older builds the menu item is missing; update the app first.

1. Get the build: `scripts/zem/update-frontend.sh` (downloads the `zem-latest` release into
   `~/oz-space/ops/oz-lab/dist`; set `ZEM_HOME` for another folder). Or by hand: download `zem-dist.tgz` from the
   [`zem-latest` release](https://github.com/hazem3500/t3code/releases/tag/zem-latest) and
   unpack it into an empty folder.
2. In T3 Code: **View → Use Custom Frontend…**, pick `~/oz-space/ops/oz-lab/dist`, then **Trust and Use**.
3. Open **Settings → Labs**, scroll to **Oz Lab**, turn on what you want.

## Update

Run `scripts/zem/update-frontend.sh` again, then **View → Reload**. The previous build stays in
`~/oz-space/ops/oz-lab/dist.prev`; to roll back, `rm -rf ~/oz-space/ops/oz-lab/dist && mv ~/oz-space/ops/oz-lab/dist.prev ~/oz-space/ops/oz-lab/dist`.

A job on the server box (`scripts/zem/daily-sync.sh`, every 30 minutes) publishes every new `zem/frontend` commit as
`zem-latest`, which the Mac app installs from. It builds on the nightly the local server runs, or on `zem/base` when the
server is older; `zem/base` only moves forward after the server does. A conflict leaves `zem-latest` on the last good
build and fails the job.

**Fit check:** the browser install on the server box is refreshed when the build's orchestration protocol (the
`ORCHESTRATION_PROTOCOL_VERSION` T3 itself checks) equals the server's, then probed (`/` and the main script) and rolled
back to `dist.prev` if the probe fails. A protocol change waits for a server update.

## Fallback

- **View → Restore Bundled Frontend** puts the stock UI back.
- If the custom UI fails to load, the error screen has **Use bundled frontend**.
- Feature off switches are per device (saved in the browser storage of the app), so turning a
  flag off is instant and needs no rebuild.

## Use it in the browser (t3 serve)

`t3 serve` always serves its bundled UI and has no hot-swap, so run the Oz Lab build on a second
port instead. `scripts/zem/zem-web.js` (plain Node, no packages) serves `~/oz-space/ops/oz-lab/dist` and passes
`/api`, `/ws`, `/oauth`, `/.well-known` and `/mcp` through to the server untouched, so sign-in and
data are the server's own. The server's own address keeps the stock UI.

```sh
scripts/zem/update-frontend.sh                    # build into ~/oz-space/ops/oz-lab/dist
cp scripts/zem/zem-web.js ~/oz-space/ops/oz-lab/
node ~/oz-space/ops/oz-lab/zem-web.js                           # 127.0.0.1:3774 -> server on 127.0.0.1:3773
tailscale serve --bg --https=8448 http://127.0.0.1:3774   # optional: reach it from your tailnet
```

Settings: `ZEM_PORT`, `ZEM_DIST`, `T3_PORT`. Run it as a service (for example a systemd user
unit with `Restart=on-failure`) to keep it up. The new address is a new browser origin, so pair
it once like any new device, and Oz Lab switches start off there.

Fallback: open the server's own address (stock UI). To remove it, stop the service and
`tailscale serve --https=8448 off`.

## Features (Settings → Labs → Oz Lab)

| Flag                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work and Personal tint | Blue stripe on Work threads and green on Personal in the sidebar, and a Work chip on the thread.                                                                                                                                                                                                                                                                                                                                                                                             |
| Sidebar filter         | All / Work / Personal switch, per-project hide, saved presets.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Day-off guard          | On chosen days off, Work threads show a banner and ask before sending.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Thread overview        | An Overview tab in the right panel: status, decisions, PRs, workers and changes for the thread. Open it from the "+" menu or Mod+Shift+B (toggles it).                                                                                                                                                                                                                                                                                                                                       |
| Thread origin          | Chip showing who started a thread (bot, another thread, an agent) and a link to its card.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Ping and Board buttons | One click adds a "ping me when done" or "use the board for decisions" line to the next message. Both texts are editable.                                                                                                                                                                                                                                                                                                                                                                     |
| Image link previews    | Thumbnails under image links in messages. PR links keep upstream's preview card.                                                                                                                                                                                                                                                                                                                                                                                                             |
| Token and cost hints   | Token totals per thread from turns that report usage; a $ estimate only if you enter prices.                                                                                                                                                                                                                                                                                                                                                                                                 |
| Thread tabs            | Tab bar above the chat, kept per space. Ctrl/Cmd+click a sidebar thread to open a tab. Mod+Alt+←/→ or 1–9 to switch, Mod+Alt+W to close, drag to reorder. A settled thread's tab closes once you leave it.                                                                                                                                                                                                                                                                                   |
| Jump palette           | Mod+Alt+J: recent threads first, type to match title, project, branch or label. Idea from Orca's jump palette.                                                                                                                                                                                                                                                                                                                                                                               |
| Thread labels          | Your own labels per thread (thread strip), and a label picker in the sidebar. Idea from Amp's thread labels.                                                                                                                                                                                                                                                                                                                                                                                 |
| Kanban                 | Threads in four columns by live state: Working, Waiting on you, In review (open PR), Done (marked done or merged in the last week). Follows the All / Work / Personal space. Sidebar entry or Mod+Alt+K, Esc closes. Cards show project, PR state and checks, running workers, and on Waiting cards a read-only link to the thread's Board card. A view only: nothing is dragged or stored, the Board stays the to-do list. Layout idea from [t3kanban](https://github.com/what1f/t3kanban). |
| Spaces                 | Arc-style spaces you make yourself, each with its own projects, colour and icon. Switch at the foot of the sidebar, with a sideways swipe, Ctrl+1–9 (Alt+Shift+1–9 off Mac) or Ctrl+0 for All. Work defaults to blue and Personal to green. Each space keeps its own tabs, and switching brings back the tab you last had open there. All shows every space's tabs in space order. With both on, Mod+Alt+←/→ moves between tabs and adding Shift moves between spaces.                       |
| Ask Chief of Staff     | A right-panel tab that asks your OpenMausBot Chief of Staff about the thread. Pair it in Settings → Labs → Oz Lab: Panels.                                                                                                                                                                                                                                                                                                                                                                   |
| Chief of Staff chat    | A button on every screen that opens your real Chief of Staff conversation (the same one as in OpenMausBot, not a copy), with pictures and files. A floating panel on desktop, a bottom sheet you can drag away on a phone. Sending from a thread adds its title, project, PR and state. Needs the Chief of Staff pairing and a sign-in on the Oz Lab address.                                                                                                                                |

Work vs Personal comes from config only: a list of patterns matched against each project's
folder, repo and title, plus a per-project override table. Nothing is hardcoded.

## The OpenMausBot bridge (`/zem/omb`)

`omb-bridge.cjs` runs inside `zem-web.js` and is the only place that holds the OpenMausBot
pairing token (a file only your user can read, outside any repo). The web build calls same-origin
`/zem/omb/...` routes and never sees a key. A request is answered only when all of these hold:

1. The host opted in with `ZEM_OMB_LOGINS` (otherwise the bridge answers 503).
2. It came through `tailscale serve` from a listed tailnet login.
3. It carries the `X-Zem-Omb` header and a same-origin or exact desktop-app `Origin`
   (`t3code://app`, `t3code-dev://app`; CORS answers name only those, never `*`, no credentials).
4. It carries a live T3 session for this environment with `orchestration:operate`, checked
   against the T3 server's own `/api/auth/session` over loopback. A cookie or bearer token is
   cached for 15 s. A DPoP token (`Authorization: DPoP`, plus a `DPoP` proof signed for
   `GET https://<public host>/api/auth/session`) is asked about on every request and never
   cached, because T3 records each proof and refuses a replay. Set `ZEM_OMB_PUBLIC_HOST` to the
   exact `host[:port]` people use if `tailscale serve` does not forward it.

The bridge never logs message text, file names or credentials. Files go up through `/upload` and
a send may only name files that route returned; pictures come back through `/attachment/<name>`
as PNG, JPEG, WebP or GIF only.

## Build it yourself

`scripts/zem/box.sh` runs on a Linux build box: `box.sh check` (typecheck, lint, format) and
`box.sh dist` (builds `apps/web` and packs `out/zem-dist.tgz`). `scripts/zem/sync.sh` is the
daily rebase job.
