# Oz Lab frontend

A personal build of the T3 Code web UI with extra beta features. Use it in T3 Code Desktop
through the custom frontend hot-swap (see `docs/user/custom-frontends.md`), or in the browser
next to a `t3 serve` server (below). Every feature sits behind its own switch in
**Settings → Labs → Oz Lab** (one short list; days off, pairing and spaces sit under More) and starts on. With everything switched off it behaves like the stock UI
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
it once like any new device, and Oz Lab switches start on there.

Fallback: open the server's own address (stock UI). To remove it, stop the service and
`tailscale serve --https=8448 off`.

## Features (Settings → Labs → Oz Lab)

| Flag               | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Day-off guard      | On chosen days off, threads in a space with its guard on show a banner and ask before sending.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Calm thread        | A finished turn folds everything the agent did into one line above its answer ("Worked 12m 3s · ran 3 commands · changed 4 files"). Tap the line to see the work. Uses the stock turn fold; only its label changes.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Side view          | The work itself beside a thread: the newest picture or live preview page (tap opens Design mode, or the image viewer or preview until that lands), one plain sentence on what is happening and what comes next, and the one thing to do now (answer, merge, open, continue). Pull requests, helpers and files fold into one quiet line. Work with nothing to see shows what changed in plain words; a thread with nothing to say shows no side view. A column on wide windows, a strip under the header that pulls open as a sheet on phones and narrow windows. Mod+Shift+B or the title-bar button puts it away and brings it back. |
| Design mode        | Mod+Shift+D, the preview’s design button or the side view’s live page turns the preview into the whole window. Hover shows the element, its margin and padding and its component; click picks, Shift-click adds, drag marks an area. Type or speak what should change and send: the agent gets each element with its source file and line, its styles and a cropped picture. Streamed pages (web and phone) mark by tap or box and send the picture. Esc clears, then leaves. Off by default while it is proven.                                                                                                                      |
| Thread tabs        | Tab bar above the chat, kept per space. Ctrl/Cmd+click a sidebar thread to open a tab. Mod+Alt+←/→ or 1–9 to switch, Mod+Alt+W to close, drag to reorder. A settled thread's tab closes once you leave it.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Spaces             | Arc-style spaces you make yourself, each with its own projects, colour and icon. Switch at the foot of the sidebar, with a sideways swipe, Ctrl+1–9 (Alt+Shift+1–9 off Mac) or Ctrl+0 for All. Work defaults to blue and Personal to green. Each space keeps its own tabs, and switching brings back the tab you last had open there. All shows every space's tabs in space order. With both on, Mod+Alt+←/→ moves between tabs and adding Shift moves between spaces.                                                                                                                                                                |
| Ask Chief of Staff | A right-panel tab that asks your OpenMausBot Chief of Staff about the thread. Pair it in Settings → Labs → Oz Lab: Panels.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Chief of Staff chat | Off until a security review passes. A button on every screen that opens your real Chief of Staff conversation (the same one as in OpenMausBot, not a copy), with pictures and files. A floating panel on desktop, a bottom sheet you can drag away on a phone. Sending from a thread adds its title, project, PR and state. Needs the Chief of Staff pairing and a sign-in on the Oz Lab address. |

## The OpenMausBot bridge (`/zem/omb`)

`omb-bridge.cjs` runs inside `zem-web.js` and is the only place that holds the OpenMausBot
pairing token (a file only your user can read, outside any repo). The web build calls same-origin
`/zem/omb/...` routes and never sees a key. A request is answered only when all of these hold:

1. The host opted in with `ZEM_OMB_LOGINS` (otherwise the bridge answers 503).
2. It came through `tailscale serve` from a listed tailnet login. The login header is trusted
   only on a loopback connection. `ZEM_OMB_ALLOW_LOOPBACK=1` skips the login for local requests,
   is for development only, and is ignored when forwarding headers (`X-Forwarded-For` and kin)
   are present.
3. It carries the `X-Zem-Omb` header and a same-origin or exact desktop-app `Origin`
   (`t3code://app`, `t3code-dev://app`; CORS answers name only those, never `*`, no credentials).
4. It carries a live T3 session for this environment with `orchestration:operate` (cookie or
   bearer token, checked against the T3 server's own `/api/auth/session` over loopback and cached
   for 15 s), **or**, for the desktop app, which has no cookie for this address, a device token.

A device token comes from a one-time code. On the Oz Lab host run `node zem-devices.cjs code`
(add `--tell-bot` to also tell the Chief of Staff that a code was minted; the code itself is
only printed in the terminal). Minting a code also clears the wrong-code lockout. The code works once and expires in 10 minutes; five wrong
tries in ten minutes lock pairing for the rest of that window. The app enters it, gets its own
token and sends it as `X-Zem-Omb-Token`. The token reaches only the chat routes (health, `/cos`,
`/upload`, pictures), never pairing, the fleet or other routes. The host keeps only SHA-256
hashes (`ZEM_OMB_DEVICES_FILE`, mode 0600), and a token stops working after 30 idle days or 90 days in all.
`zem-devices.cjs list` shows paired devices and when each expires and `revoke <id|all>` cuts one off at once. Copy
`omb-bridge.cjs`, `omb-devices.cjs` and `zem-devices.cjs` next to `zem-web.js`.

The bridge never logs message text, file names or credentials. Files go up through `/upload` and
a send may only name files that route returned (text containing an `<attached-image` or
`<attached-file` tag is refused); pictures come back through `/attachment/<name>`, only for
names the bridge itself returned, as PNG, JPEG, WebP or GIF only.

## Build it yourself

`scripts/zem/box.sh` runs on a Linux build box: `box.sh check` (typecheck, lint, format) and
`box.sh dist` (builds `apps/web` and packs `out/zem-dist.tgz`). `scripts/zem/sync.sh` is the
daily rebase job.
