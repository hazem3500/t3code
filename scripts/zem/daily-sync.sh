#!/usr/bin/env bash
# Keep the Oz Lab browser install (~/T3Zem, served by t3-zem-web) on the latest zem/frontend build.
# Run every 30 minutes by the t3-zem-sync user timer (hazem3500/oz-home, ops/oz-box). This tracked file is the only
# copy: the old runner path just execs it. The last line it prints is the reason for a non-zero exit, which is what
# the box's failed-unit card shows.
#   1. sync.sh publishes zem-latest for every new zem/frontend head (the Mac app installs from it), built on the
#      server's nightly, or on zem/base when the server is older.
#   2. Fit check: install only when the build's orchestration protocol equals the server's (that is what T3 itself
#      checks), so a build on a newer nightly still installs on an older server; else keep the install, exit 4.
#   3. Install, restart t3-zem-web, probe / and the main script; a failed probe rolls back to dist.prev (exit 8).
# Exit: 0 ok or nothing to do, 3 rebase conflict, 4 build does not fit the server,
#       6 cannot read the release, 7 cannot refresh the checkout, 8 new build failed its probe (rolled back).
set -uo pipefail
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
REPO=${ZEM_REPO:-$HOME/work/t3-zem-frontend}
ZHOME=${ZEM_HOME:-$HOME/T3Zem}
PORT=${ZEM_PORT:-3774}
FORK=${ZEM_FORK:-hazem3500/t3code}
RUNNER=${ZEM_RUNNER_DIR:-$HOME/work/t3-zem-runner}
die() { echo "[zem-daily] $2"; exit "$1"; }

if [ -z "${ZEM_DAILY_COPY:-}" ]; then
  # The checkout moves under a run (sync rebases it), so run from a copy of the newest tracked file.
  git -C "$REPO" fetch -q fork zem/frontend zem/base && git -C "$REPO" checkout -q -B zem/frontend fork/zem/frontend ||
    die 7 "cannot refresh the checkout $REPO (dirty or no network)"
  copy=$(mktemp)
  cp "$REPO/scripts/zem/daily-sync.sh" "$copy"
  ZEM_DAILY_COPY=$copy exec bash "$copy" "$@"
fi
[ "$ZEM_DAILY_COPY" = "$0" ] && rm -f "$0"
exec 9>"$XDG_RUNTIME_DIR/zem-daily-sync.lock"
flock -n 9 || die 0 "another run is in progress"
. "$REPO/scripts/zem/zem-lib.sh"
export ZEM_FORK="$FORK"

server=$(zem_server_tag) || die 4 "cannot tell which T3 version the server runs (no 't3 serve' process)"
log=$(mktemp "$XDG_RUNTIME_DIR/zem-sync.XXXXXX")
trap 'rm -f "$log"' EXIT
# The warm build box sometimes never comes up; one try on a fresh heavy box keeps that from holding up an update.
build='--type large --timeout 2300 --pull out/zem-dist.tgz -- env ZEM_BUILT_ON="$ZEM_BUILT_ON" ./box.sh dist'
ZEM_TARGET_TAG=$server ZEM_RUNNER_DIR=$RUNNER \
ZEM_BUILD_CMD="oz-boat exec --ci $build || { echo '[zem-sync] build box failed, retrying on a heavy box'; oz-boat exec --ci --heavy $build; }" \
  ${ZEM_SYNC_CMD:-"$REPO/scripts/zem/sync.sh"} 2>&1 | tee "$log"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  why=$(grep '^\[zem-sync\]' "$log" | tail -1)
  die "$rc" "not installed, sync stopped (exit $rc): ${why#\[zem-sync\] }"
fi

want=$(zem_asset zem-commit.txt)
built=$(zem_published_built_on)
have=$(cat "$ZHOME/dist/zem-commit.txt" 2>/dev/null || true)
echo "[zem-daily] release ${want:0:8} built on ${built:-unknown}, server runs $server, installed ${have:0:8}"
[ -n "$want" ] || die 6 "cannot read the published zem-latest build"
server_proto=$(zem_server_protocol) || die 4 "cannot read the server's orchestration protocol on :${T3_PORT:-3773}"
want_proto=$(zem_build_protocol "$want" "$(zem_asset zem-protocol.txt)")
[ "$want_proto" = "$server_proto" ] || die 4 "published build ${want:0:8} speaks protocol ${want_proto:-unknown} but the server ($server) speaks $server_proto; kept the install on ${have:0:8}"
[ "$have" != "$want" ] || { echo "[zem-daily] install is up to date"; exit 0; }

why=
probe() {
  local base=http://127.0.0.1:$PORT i idx js got
  for i in $(seq 1 20); do idx=$(curl -fsS -m 5 "$base/" 2>/dev/null) && break; sleep 1; done
  [ -n "${idx:-}" ] || { why="/ does not answer on :$PORT"; return 1; }
  js=$(printf '%s' "$idx" | grep -oE 'src="[^"]*assets/[^"]*\.js"' | head -1 | sed 's/^src="//; s/"$//; s#^\./#/#')
  [ -n "$js" ] || { why="index has no main script"; return 1; }
  [ "${js#/}" != "$js" ] || js=/$js
  got=$(curl -fsS -m 15 -o /dev/null -w '%{size_download} %{content_type}' "$base$js" 2>/dev/null)
  [[ $got =~ ^[1-9][0-9]{2,}\ .*javascript ]] || { why="main script $js answered '${got:-nothing}'"; return 1; }
}
restart() { ${ZEM_RESTART_CMD:-systemctl --user restart t3-zem-web}; }

out=$(ZEM_HOME=$ZHOME ${ZEM_INSTALL_CMD:-bash "$REPO/scripts/zem/update-frontend.sh"} 2>&1) ||
  die 6 "could not download the new build, kept the install on ${have:0:8}: $(printf '%s' "$out" | tail -1)"
printf '%s\n' "$out" | grep Installed
rollback() {
  [ -d "$ZHOME/dist.prev" ] || die 8 "new build failed ($why) and there is no dist.prev to roll back to"
  rm -rf "$ZHOME/dist" && mv "$ZHOME/dist.prev" "$ZHOME/dist" && restart
  die 8 "new build ${want:0:8} failed ($why); rolled back to ${have:0:8}"
}
[ "$(cat "$ZHOME/dist/zem-commit.txt" 2>/dev/null)" = "$want" ] || { why="installed tarball is not ${want:0:8}"; rollback; }
for f in zem-web.js omb-bridge.cjs omb-devices.cjs zem-devices.cjs; do
  [ -f "$REPO/scripts/zem/$f" ] && cp "$REPO/scripts/zem/$f" "$ZHOME/$f"
done
restart
probe || rollback
echo "[zem-daily] browser install refreshed to ${want:0:8} on $server"
