#!/usr/bin/env bash
# Offline check of daily-sync.sh's fit check, install, health probe and rollback (gh, sync and install are stubbed).
# Run: bash scripts/zem/daily-sync.test.sh
set -uo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
W=$(mktemp -d); trap 'kill $SRV 2>/dev/null; rm -rf "$W"' EXIT
PORT=$((20000 + RANDOM % 20000))
mkdir -p "$W/bin" "$W/home/dist" "$W/fix"

# Fixtures: a good build (index + a >10 kB script) and a broken one (index points at a missing script).
mk() { # name commit built-on with-script [protocol]
  mkdir -p "$W/fix/$1/assets"; printf '%s' "$2" >"$W/fix/$1/zem-commit.txt"; printf '%s' "$3" >"$W/fix/$1/zem-built-on.txt"
  printf '%s' "${5:-2}" >"$W/fix/$1/zem-protocol.txt"
  printf '<script type="module" src="/assets/index-x.js"></script>' >"$W/fix/$1/index.html"
  [ "$4" = 1 ] && head -c 20000 /dev/zero | tr '\0' 'a' >"$W/fix/$1/assets/index-x.js"
}
mk old oldoldoldold v1.0.0-nightly.1 1
mk good newnewnewnew v1.0.0-nightly.1 1
mk broken badbadbadbad v1.0.0-nightly.1 0
mk newer newerbasebld v1.0.0-nightly.9 1
mk proto3 proto3proto3 v1.0.0-nightly.1 1 3
cp -a "$W/fix/old/." "$W/home/dist/"

# Stubs: gh serves the "release" named in $W/rel; install swaps in $W/fix/$(cat $W/rel).
cat >"$W/bin/gh" <<'EOF'
#!/usr/bin/env bash
[ "$1 $2" = "release download" ] || { echo "stub gh: $*" >&2; exit 1; }
f=$(sed 's/.*-p \([^ ]*\) .*/\1/' <<<"$*"); cat "$W_FIX/$(cat "$W_REL")/$f"
EOF
cat >"$W/install" <<'EOF'
#!/usr/bin/env bash
rm -rf "$ZEM_HOME/dist.prev"; mv "$ZEM_HOME/dist" "$ZEM_HOME/dist.prev"; cp -a "$W_FIX/$(cat "$W_REL")" "$ZEM_HOME/dist"
echo "Installed to $ZEM_HOME/dist"
EOF
chmod +x "$W/bin/gh" "$W/install"
python3 -I -m http.server "$PORT" -d "$W/home/dist" --bind 127.0.0.1 >/dev/null 2>&1 & SRV=$!

run() { # release-name server-tag [server-protocol]
  echo "$1" >"$W/rel"
  W_FIX=$W/fix W_REL=$W/rel PATH="$W/bin:$PATH" XDG_RUNTIME_DIR=$W ZEM_DAILY_COPY=test ZEM_REPO=$REPO ZEM_HOME=$W/home ZEM_PORT=$PORT \
    ZEM_SERVER_VERSION=$2 ZEM_SERVER_PROTOCOL=${3:-2} ZEM_SYNC_CMD=true ZEM_INSTALL_CMD="$W/install" ZEM_RESTART_CMD=true \
    bash "$REPO/scripts/zem/daily-sync.sh" >"$W/out" 2>&1
}
fails=0
check() { # name expected-exit expected-installed-commit
  local rc=$? have; have=$(cat "$W/home/dist/zem-commit.txt")
  if [ "$rc" = "$2" ] && [ "$have" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: exit $rc (want $2), installed $have (want $3)"; sed 's/^/     /' "$W/out"; fails=$((fails + 1)); fi
}
sleep 1
run good 1.0.0-nightly.1;   check "fitting build installs"               0 newnewnewnew
run good 1.0.0-nightly.1;   check "nothing to do when up to date"        0 newnewnewnew
run proto3 1.0.0-nightly.2; check "build for another protocol is skipped" 4 newnewnewnew
tail -1 "$W/out" | grep -q 'speaks protocol 3' || { echo "FAIL last line is not the reason: $(tail -1 "$W/out")"; fails=$((fails + 1)); }
run newer 1.0.0-nightly.1;  check "newer-base build installs on an older server with the same protocol" 0 newerbasebld
run broken 1.0.0-nightly.1; check "failed probe rolls back to dist.prev" 8 newerbasebld
tail -1 "$W/out" | grep -q 'rolled back' || { echo "FAIL last line is not the reason: $(tail -1 "$W/out")"; fails=$((fails + 1)); }
exit $((fails > 0))
