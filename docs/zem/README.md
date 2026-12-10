# Zem frontend

A personal build of the T3 Code web UI with extra beta features, used through T3 Code's
custom frontend hot-swap (see `docs/user/custom-frontends.md`). Every feature sits behind its
own switch in **Settings → Labs → Zem lab** and starts off. With everything off it behaves like
the stock UI of the nightly it is based on.

## Swap it in

1. Get the build: `scripts/zem/update-frontend.sh` (downloads the `zem-latest` release into
   `~/T3Zem/dist`). Or by hand: download `zem-dist.tgz` from the
   [`zem-latest` release](https://github.com/hazem3500/t3code/releases/tag/zem-latest) and
   unpack it into an empty folder.
2. In T3 Code: **View → Use Custom Frontend…**, pick `~/T3Zem/dist`, then **Trust and Use**.
3. Open **Settings → Labs**, scroll to **Zem lab**, turn on what you want.

## Update

Run `scripts/zem/update-frontend.sh` again, then **View → Reload**. The previous build stays in
`~/T3Zem/dist.prev`; to roll back, `rm -rf ~/T3Zem/dist && mv ~/T3Zem/dist.prev ~/T3Zem/dist`.

A daily job rebases `zem/frontend` onto the newest upstream nightly tag. A clean rebase is
rebuilt and republished as `zem-latest`. If the rebase conflicts, `zem-latest` stays on the last
good build and a draft PR named "Sync conflicts with …" appears in this fork. If there is no new
nightly, nothing happens. The release title says which nightly it is built on.

**Version match:** the UI expects the server it ships with. If your app is on an older nightly
than the release title and something misbehaves, update the app or restore the bundled frontend.

## Fallback

- **View → Restore Bundled Frontend** puts the stock UI back.
- If the custom UI fails to load, the error screen has **Use bundled frontend**.
- Feature off switches are per device (saved in the browser storage of the app), so turning a
  flag off is instant and needs no rebuild.

## Features (Settings → Labs → Zem lab)

| Flag | What it does |
| --- | --- |
| Work / personal tint | Coloured stripe on sidebar threads and a Work chip on the thread. |
| Sidebar filter | All / Work / Personal switch, per-project hide, saved presets. |
| Day-off guard | On chosen days off, Work threads show a banner and ask before sending. |
| Board panel | A drawer with your board page (Mod+Shift+B). If its sign-in refuses to load in a frame, use **Own window**. |
| Thread origin | Chip showing who started a thread (bot, another thread, an agent) and a link to its card. |
| Ping and Board buttons | One click adds a "ping me when done" or "use the board for decisions" line to the next message. |
| Image link previews | Thumbnails under image links in messages. PR links keep upstream's preview card. |
| Token and cost hints | Token totals per thread from turns that report usage; a $ estimate only if you enter prices. |
| Thread tabs | Tab bar above the chat. Ctrl/Cmd+click a sidebar thread to open a tab. Mod+Alt+←/→ or 1–9 to switch, Mod+Alt+W to close, drag to reorder. |
| Jump palette | Mod+Alt+J: recent threads first, type to match title, project, branch or label. Idea from Orca's jump palette. |
| Thread labels | Your own labels per thread (thread strip), and a label picker in the sidebar. Idea from Amp's thread labels. |

Work vs Personal comes from config only: a list of patterns matched against each project's
folder, repo and title, plus a per-project override table. Nothing is hardcoded.

## Build it yourself

`scripts/zem/box.sh` runs on a Linux build box: `box.sh check` (typecheck, lint, format) and
`box.sh dist` (builds `apps/web` and packs `out/zem-dist.tgz`). `scripts/zem/sync.sh` is the
daily rebase job.
