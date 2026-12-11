#!/usr/bin/env bash
# Tracked copy. The "Zem frontend daily sync" automation runs ~/work/t3-zem-runner/daily-sync.sh on oz-box;
# keep the two in sync when editing.
# Daily Zem sync: rebase + rebuild on Boat + republish (scripts/zem/sync.sh), then refresh the
# browser install in ~/T3Zem only when the published build matches the nightly the local
# t3 server is running (the UI expects its own server version).
set -uo pipefail
export XDG_RUNTIME_DIR=/run/user/$(id -u)
REPO=/home/hazem/work/t3-zem-frontend
ZEM_RUNNER_DIR=/home/hazem/work/t3-zem-runner \
ZEM_BUILD_CMD='oz-boat exec --ci --type large --timeout 2300 --pull out/zem-dist.tgz -- ./box.sh dist' \
  "$REPO/scripts/zem/sync.sh"
rc=$?
[ $rc -eq 0 ] || { echo "[zem-daily] sync failed (exit $rc)"; exit $rc; }
built=$(gh release view zem-latest -R hazem3500/t3code --json name -q .name | grep -oE 'v[0-9][^)]*')
server=$(ps -eo args | grep -oE '/\.t3/runtime/versions/[^/]+/t3 serve' | head -1 | cut -d/ -f5)
have=$(cat "$HOME/T3Zem/dist/zem-commit.txt" 2>/dev/null)
want=$(git -C "$REPO" rev-parse fork/zem/frontend 2>/dev/null)
echo "[zem-daily] release built on $built, server runs ${server:-unknown}, installed ${have:0:8}, branch ${want:0:8}"
if [ "v$server" = "$built" ] && [ "$have" != "$want" ]; then
  ZEM_HOME="$HOME/T3Zem" bash "$REPO/scripts/zem/update-frontend.sh" | grep Installed
  cp "$REPO/scripts/zem/zem-web.js" "$HOME/T3Zem/zem-web.js"
  [ -f "$REPO/scripts/zem/omb-bridge.cjs" ] && cp "$REPO/scripts/zem/omb-bridge.cjs" "$HOME/T3Zem/omb-bridge.cjs"
  [ -f "$REPO/scripts/zem/board-bridge.cjs" ] && cp "$REPO/scripts/zem/board-bridge.cjs" "$HOME/T3Zem/board-bridge.cjs"
  systemctl --user restart t3-zem-web && echo "[zem-daily] browser install refreshed"
elif [ "v$server" != "$built" ]; then
  echo "[zem-daily] version mismatch: browser install left on its current build"
fi
