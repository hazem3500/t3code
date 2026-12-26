#!/usr/bin/env bash
# Runs on a remote build box. Keeps a clone of the fork's zem/frontend in ~/t3z and runs one step.
#   box.sh check   typecheck + lint + format check of the web app
#   box.sh dist    build apps/web and pack dist into ./out/zem-dist.tgz (next to this script); needs ZEM_BUILT_ON,
#                  the T3 nightly tag the build is for, recorded in the tarball as zem-built-on.txt
#   box.sh sh CMD  run CMD inside the clone
set -euo pipefail
REPO_URL="${ZEM_REPO_URL:-https://github.com/hazem3500/t3code.git}"
BRANCH="${ZEM_BRANCH:-zem/frontend}"
export RUNNER_DIR="$PWD"
[ -f "$HOME/.config/vite-plus/env" ] && . "$HOME/.config/vite-plus/env"
export PATH="$HOME/.vite-plus/bin:$PATH"
if ! command -v vp >/dev/null; then
  curl -fsSL https://vite.plus | bash >/tmp/vpinstall.log 2>&1 || { tail -20 /tmp/vpinstall.log; exit 1; }
  . "$HOME/.config/vite-plus/env"
fi
D="$HOME/t3z"
[ -d "$D/.git" ] || git clone -q --depth 50 --branch "$BRANCH" "$REPO_URL" "$D"
cd "$D"
git fetch -q --depth 50 origin "$BRANCH" && git reset -q --hard FETCH_HEAD
echo "HEAD $(git log -1 --format='%h %s')"
step="${1:-check}"
shift || true
case "$step" in
  check)
    vp i >/dev/null 2>&1
    (cd apps/web && vp run typecheck 2>&1 | grep -E "error TS|Found [0-9]+ error|Failed to parse" || true)
    # Upstream's lint config uses the effecttsgo plugin, which only the Effect build of Oxlint knows.
    pnpm exec effect-tsgo vp lint apps/web/src 2>&1 | tail -3
    pnpm exec effect-tsgo vp fmt --check apps/web/src 2>&1 | tail -2
    ;;
  dist)
    [[ ${ZEM_BUILT_ON:-} =~ ^v[0-9] ]] || { echo "set ZEM_BUILT_ON to the nightly tag this build is for" >&2; exit 2; }
    vp i >/dev/null 2>&1
    (cd apps/web && vp build 2>&1 | tail -4)
    test -f apps/web/dist/index.html
    mkdir -p "$RUNNER_DIR/out"
    git log -1 --format='%H' >apps/web/dist/zem-commit.txt
    printf '%s\n' "$ZEM_BUILT_ON" >apps/web/dist/zem-built-on.txt
    # The installer's fit check: a server accepts this UI when their orchestration protocols match.
    sed -n 's/^export const ORCHESTRATION_PROTOCOL_VERSION = \([0-9]*\);.*/\1/p' packages/contracts/src/environment.ts >apps/web/dist/zem-protocol.txt
    grep -qE '^[0-9]+$' apps/web/dist/zem-protocol.txt
    # Pack a settled copy: build helpers can still touch dist/assets after vp build returns,
    # and tar exits 1 ("file changed as we read it") when a directory moves under it.
    sleep 2
    rm -rf /tmp/zem-dist-stage && cp -a apps/web/dist /tmp/zem-dist-stage
    tar czf "$RUNNER_DIR/out/zem-dist.tgz" -C /tmp/zem-dist-stage .
    tar tzf "$RUNNER_DIR/out/zem-dist.tgz" ./index.html ./zem-commit.txt >/dev/null
    ls -la "$RUNNER_DIR/out/zem-dist.tgz"
    ;;
  sh) bash -lc "$*" ;;
  *) echo "unknown step $step" >&2; exit 2 ;;
esac
